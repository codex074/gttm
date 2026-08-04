// dime-notify — receives the admin-signup-notification call from the
// Postgres trigger in ../schema/002-signup-webhook-trigger.sql (via
// pg_net), emails ADMIN_EMAIL. Internal-only: no published port, reachable
// solely from dime-db over this project's docker network (see
// ../docker-compose.yml).
//
// Auth is a plain shared-secret header comparison against WEBHOOK_SECRET —
// no JWT/signature scheme, since the caller is our own trigger function (we
// control the exact header it sends), not a third-party webhook sender with
// its own signing convention to reverse-engineer. See the trigger SQL file
// for why this replaced the originally-planned GoTrue webhook mechanism.

import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';

const PORT = Number(process.env.PORT || 8787);
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;

if (!WEBHOOK_SECRET) throw new Error('WEBHOOK_SECRET is required');
if (!ADMIN_EMAIL) throw new Error('ADMIN_EMAIL is required');

const transport = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: process.env.SMTP_USER
    ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
    : undefined,
});

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function secretMatches(req) {
  const provided = req.headers['x-webhook-secret'];
  if (typeof provided !== 'string') return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(WEBHOOK_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function notifyAdmin(payload) {
  const email = payload?.email ?? '(unknown email)';
  const provider = payload?.provider ?? '(unknown provider)';
  await transport.sendMail({
    from: process.env.SMTP_USER,
    to: ADMIN_EMAIL,
    subject: `Dime Port Dashboard — new signup: ${email}`,
    text: `New account signed up.\n\nEmail: ${email}\nProvider: ${provider}\n`,
  });
}

const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/signup') {
    res.writeHead(404).end();
    return;
  }

  const body = await readBody(req);
  if (!secretMatches(req)) {
    console.error('dime-notify: rejected request — missing or wrong x-webhook-secret');
    res.writeHead(401).end();
    return;
  }

  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    res.writeHead(400).end();
    return;
  }

  // Respond before the email send completes — pg_net's http_post is async
  // and doesn't block the triggering transaction either way, but there's no
  // reason to hold this connection open on a slow/down SMTP server.
  res.writeHead(200).end();

  try {
    await notifyAdmin(payload);
  } catch (error) {
    console.error('dime-notify: failed to send admin notification email', error);
  }
});

server.listen(PORT, () => {
  console.log(`dime-notify listening on :${PORT}`);
});
