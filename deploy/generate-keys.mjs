#!/usr/bin/env node
// Generates the JWT_SECRET / ANON_KEY / SERVICE_ROLE_KEY / WEBHOOK_SECRET
// values deploy/.env needs. Run with: node deploy/generate-keys.mjs
//
// ANON_KEY and SERVICE_ROLE_KEY are HS256 JWTs signed with JWT_SECRET,
// carrying { role: "anon" } / { role: "service_role" } — this is what
// PostgREST expects from a self-hosted Supabase-style stack (same shape
// Supabase's managed anon/service_role keys already have).
//
// Deliberately dependency-free (raw HS256 signing via node:crypto) rather
// than pulling in `jose` — this is a one-off admin script, not app runtime
// code, and the root package.json otherwise has no reason to depend on it
// (see CLAUDE.md: don't add libraries without a strong reason).
import { createHmac, randomBytes } from 'node:crypto';

function base64url(input) {
  return Buffer.from(input).toString('base64url');
}

function signHS256(payload, secret) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const signature = createHmac('sha256', secret)
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

const JWT_SECRET = randomBytes(48).toString('base64');
const WEBHOOK_SECRET = randomBytes(32).toString('base64');

const issuedAt = Math.floor(Date.now() / 1000);
const tenYearsFromNow = issuedAt + 10 * 365 * 24 * 60 * 60;

function makeKey(role) {
  return signHS256({ role, iss: 'supabase', iat: issuedAt, exp: tenYearsFromNow }, JWT_SECRET);
}

const ANON_KEY = makeKey('anon');
const SERVICE_ROLE_KEY = makeKey('service_role');

console.log(`JWT_SECRET=${JWT_SECRET}`);
console.log(`ANON_KEY=${ANON_KEY}`);
console.log(`SERVICE_ROLE_KEY=${SERVICE_ROLE_KEY}`);
console.log(`WEBHOOK_SECRET=${WEBHOOK_SECRET}`);
console.log('');
console.log('# Paste the 4 lines above into deploy/.env.');
console.log('# VITE_SUPABASE_ANON_KEY (in the app repo root .env.local) must equal ANON_KEY exactly.');
