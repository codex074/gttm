# Hostinger VPS — infra reference

General facts about the VPS itself, kept separate from `README.md` (which is
the pharmshift-specific deploy runbook). Read this before putting a second,
unrelated project on the same box.

## Access

| | |
| --- | --- |
| Provider | Hostinger |
| Public IP | `187.77.114.175` |
| OS | Ubuntu 24.04.4 LTS (kernel `6.8.0-134-generic`) |
| Timezone | `Asia/Bangkok` (cron times in `/etc/cron.d/*` are already local, no UTC math) |
| SSH user | `codex` (sudo, in `docker` group → passwordless `docker`; `sudo` for anything else needs the account password) |
| SSH key (local machine) | `~/.ssh/pharmshift_hostinger_vps` |
| Root login | disabled |
| Password SSH auth | disabled — key-only |

```bash
ssh -i ~/.ssh/pharmshift_hostinger_vps codex@187.77.114.175
```

## Hardening already in place

- `ufw`: only `22`, `80`, `443` open (verified via `ss -tln` — nothing else listening on any interface)
- `fail2ban`: sshd jail active (`/etc/fail2ban/jail.local`)
- `unattended-upgrades`: enabled
- Root SSH + password auth both disabled (`/etc/ssh/sshd_config.d/99-hardening.conf`)

## Capacity (as of 2026-08-02)

| | |
| --- | --- |
| vCPU | 2 |
| RAM | 7.8 Gi total, ~6.5 Gi available (most of "used" is reclaimable page cache) |
| Disk | 96G total, 9G used, 87G free (`/dev/sda1` on `/`) |
| Swap | none configured |

A second small project comfortably fits. Watch RAM if adding anything JVM-based or another Postgres instance.

## Docker

- Docker CE + compose plugin, `systemctl enable`d (auto-starts on boot, confirmed)
- All pharmshift containers run with `restart: unless-stopped` / `always` → the whole stack self-heals after a reboot with no extra config
- Existing compose project: `/home/codex/pharmshift/deploy` (rsynced from this repo, **not** git-cloned — see `README.md`)
- Existing docker network: `deploy_default` (bridge)
- Containers **do not** publish ports to the host except `caddy` (80/443). Everything else (`db`, `kong`, `rest`, `realtime`) is reached only via the `deploy_default` docker network — this is the pattern to copy.

## Ingress — single Caddy owns 80/443

`pharmshift-caddy` is the only thing bound to ports 80/443 on the host (`deploy/Caddyfile`). Two processes cannot both bind 80/443, so a second project **cannot** run its own standalone reverse proxy/Caddy/nginx container with published ports — it must either:

1. **Add a site block to the existing Caddyfile** (simplest — one Caddy instance, multiple domains):
   ```caddyfile
   newproject.codex074.tech {
       reverse_proxy newproject-app:PORT
       encode gzip
   }
   ```
   For `reverse_proxy` to resolve `newproject-app` by container name, that container must be on the same docker network as `pharmshift-caddy` — either join `deploy_default` from the new compose file (`networks: default: external: true, name: deploy_default`) or attach the caddy container to the new project's network with `docker network connect`.

2. Or run a second Caddy/nginx that only talks to `pharmshift-caddy` internally on a non-80/443 port and let the existing Caddy reverse-proxy to it — more moving parts, only worth it if the new project needs its own full ingress config independent of this Caddyfile.

Caddy currently does automatic HTTPS via **HTTP-01** (works because nothing here needs DNS-01/wildcard certs). A new subdomain just needs its DNS A record pointed at `187.77.114.175` and a matching site block — Caddy issues the cert itself on first request.

## DNS

Nameservers for `codex074.tech` moved from Hostinger to **Cloudflare** on 2026-08-02 (see "Hospital PC TLS trust" below for why). Cloudflare is authoritative for the zone now — manage DNS records and proxy status in the Cloudflare dashboard, not Hostinger's.

| Domain | Points to this VPS? | Cloudflare proxy | In use |
| --- | --- | --- | --- |
| `db.codex074.tech` | yes (`187.77.114.175`) | **proxied** (orange cloud) | pharmshift's self-hosted Supabase (Postgres/PostgREST/Realtime via Kong) |
| `codex074.tech` (root) | yes, but **no matching Caddy site block** | — | free — deliberately reserved for a future project |

`codex074.tech` root or any new subdomain of it is the natural place to hang another project without buying a new domain. A new subdomain just needs a DNS record added in Cloudflare (proxied) plus a matching Caddy site block — see "Ingress" above.

## Hospital PC TLS trust — read before exposing a new subdomain to browsers

**Symptom:** a `*.codex074.tech` subdomain served by this VPS's Caddy loads fine everywhere (phones, other networks, even a phone on the *same* hospital WiFi) but fails with `NET::ERR_CERT_AUTHORITY_INVALID` in the browser specifically on hospital PCs.

**Confirmed root cause (pharmshift, 2026-08-02):** these PCs' Windows certificate store doesn't trust the CA hierarchy any free ACME provider chains through — not a network-level block (ruled out: a phone on the same hospital WiFi loads the domain fine, so no firewall/SSL-inspection appliance is intercepting it). Tried and ruled out, in order:
1. Let's Encrypt ECDSA (Caddy's default) → `ERR_CERT_AUTHORITY_INVALID`
2. Let's Encrypt RSA (`tls { key_type rsa2048 }`) → same error, still fails
3. ZeroSSL/Sectigo (`acme_ca https://acme.zerossl.com/v2/DV90`) → same error, still fails
4. Proxying REST calls through `pharmshift.vercel.app` (Next.js rewrite → VPS server-to-server) → **worked**, but only covers REST; WebSocket/Realtime doesn't proxy through a plain Vercel rewrite reliably, so Realtime stayed broken on the affected PCs, and it added a permanent extra hop + Vercel-bandwidth cost for every request.

**What actually fixed it for good:** moved `codex074.tech`'s nameservers to **Cloudflare** and enabled proxying (orange cloud) for `db.codex074.tech`, so Cloudflare's edge terminates TLS instead of Caddy/Let's Encrypt/ZeroSSL directly. Cloudflare's edge cert for the zone is issued via **Google Trust Services** — the same CA family `pharmshift.vercel.app` already used successfully, cross-signed back to the 1998 GlobalSign root. Confirmed on the actual affected PC: certificate now shows valid, and the app (both REST and Realtime) works normally again. Also confirmed WebSocket upgrades pass through Cloudflare cleanly (`101 Switching Protocols` reaching Kong/Realtime) — something the Vercel-rewrite approach couldn't do. This let pharmshift go back to calling `db.codex074.tech` directly from the browser (no app-level proxy code needed at all).

Caveat seen during testing: Cloudflare's default zone still accepts old TLS 1.0/1.1 in addition to 1.2/1.3. If a hospital PC's browser negotiates one of the old versions, Chrome shows a "connection not secure" warning (distinct from the cert-trust error, and did **not** block the connection in practice) — cosmetic only, but if it matters later, raise Cloudflare's Minimum TLS Version for the zone.

**For a new project on this VPS:** if it will ever be used from a hospital PC, expect the same `ERR_CERT_AUTHORITY_INVALID` failure the first time a browser calls its `*.codex074.tech` subdomain directly, no matter which ACME CA Caddy is configured to use. Skip re-trying CA switches — the zone is already on Cloudflare, so just add the new subdomain's DNS record with proxying **enabled** (orange cloud) and it should inherit the same fix automatically. Verify the edge cert is actually issued via a CA with an old, broadly-trusted root (check `openssl s_client -connect <domain>:443 -showcerts`) before assuming it's fixed — Cloudflare's free-tier CA assignment isn't something you control directly.

## Cron

Jobs live as plain files in `/etc/cron.d/` (not per-user crontabs) — e.g. `/etc/cron.d/pharmshift`. `cron` itself is a `systemctl enable`d system service; dropping a new file in `/etc/cron.d/` is all that's needed, no service restart or extra enablement. Follow the `deploy/cron.d/pharmshift` file in this repo as the template (root-run, absolute paths, explicit `Authorization` header, logs to `/var/log/<name>-cron.log`).

## Naming convention to keep projects from colliding

- Container names: prefix with the project name (`pharmshift-caddy`, `pharmshift-db`, …) — a second project should use its own prefix.
- Compose project directories under `/home/codex/<project-name>/`.
- Don't reuse `deploy_default` for an unrelated project's *internal* services (db, etc.) — only join it (or bridge into it) for the container(s) that Caddy needs to reach directly.

### ⚠️ `container_name` prefixing is NOT enough — Compose service-name aliases still collide

**Incident, 2026-08-05**: the `dime` project (`dimeport`) correctly prefixed
its container as `dime-rest`, and joined only that one container to
`deploy_default` (per the rule above) so `pharmshift-caddy` could reach it.
Looked correct — but Docker Compose *always* also registers the bare
**service name** (the YAML key, e.g. `rest:`) as a network alias, on every
network the container joins, and this cannot be suppressed via
`networks: <net>: aliases: []` (confirmed: Compose still applies it even
when you override with an empty list — the service-name alias isn't opt-out).
`dimeport`'s `rest:` service collided with pharmshift's own `rest:` service,
so Docker's embedded DNS silently round-robinned the hostname `rest` between
`pharmshift-rest` and `dime-rest` on `deploy_default`. Half of PharmShift's
own Kong→PostgREST requests landed on `dime-rest`'s database with a
different JWT secret and failed with `PGRST301: None of the keys was able
to decode the JWT` — an exact 50/50 flap, intermittent enough to look like
a flaky network issue rather than a config bug.

**Fix applied**: changed `deploy/kong/kong.yml`'s upstream from
`http://rest:3000/` to `http://pharmshift-rest:3000/` — the `container_name`
*is* always uniquely resolvable (Docker guarantees this regardless of who
else joins the network), only the bare service-name alias is ambiguous.

**Rule going forward**: any Kong/Caddy upstream URL that targets a
same-network container **must use `container_name`, never the bare service
name** — even for pharmshift's own services. Before joining a second
project's container to `deploy_default`, check its Compose service name
(the YAML key) doesn't match any of pharmshift's own service names
(`app`, `db`, `kong`, `rest`, `realtime`, `meta`, `studio`) — a same-name
collision is silent (no error, no crash) and only shows up as ~50%
request failures.

**Known dormant collision (not yet triggered)**: `dime-app` vs
`pharmshift-app` — both alias to bare `app` on `deploy_default` today.
Harmless only because both projects' Caddy configs already reference the
unique container names (`dime-app:80`, and pharmshift's own app isn't
routed through this VPS's Caddy at all — see `Caddyfile`). If either
config is ever changed to use the bare `app` alias, this same bug recurs.

**Fixed, 2026-08-06**: pharmshift's own `Caddyfile` had the same bare-alias
pattern on its one live route — `reverse_proxy kong:8000` (the `{$DOMAIN}`
block, i.e. `db.codex074.tech`, the domain real traffic hits). Harmless only
because no other project on this box has a `kong` service yet — but it's
the exact shape of the `rest` incident above, just not yet triggered.
Changed to `reverse_proxy pharmshift-kong:8000`. Verified before and after
via the external URL: `db.codex074.tech/rest/v1/` returns the identical
`401 Unauthorized` (Kong→PostgREST chain unchanged), `gttm.codex074.tech`
still `200`.

**Gotcha hit while applying that fix — single-file bind mounts don't follow
`sed -i`:** `Caddyfile` is bind-mounted read-only into `pharmshift-caddy`
(`./Caddyfile:/etc/caddy/Caddyfile:ro` in `pharmshift/deploy/docker-compose.yml`).
A Linux bind mount of one specific file is pinned to that file's *inode*, not
its path. `sed -i` (GNU sed's default in-place mode) edits by writing a new
temp file and renaming it over the original — that rename swaps the inode,
so the running container's mount keeps referencing the old, now-orphaned
inode and silently doesn't see the edit (`docker exec pharmshift-caddy cat
/etc/caddy/Caddyfile` still showed the pre-edit content after the host file
was already correct). `docker cp` onto the same path also fails outright
(`device or resource busy`) — it can't remove-and-replace a busy mountpoint.
The only fix once this happens is restarting the container that holds the
mount (`docker restart pharmshift-caddy` — a few seconds of downtime on
80/443, not a true zero-downtime `caddy reload`, since caddy on the *old*
process was never told to re-read a file it never saw change).
**To avoid this next time**: either edit the file with something that
rewrites in place without renaming (e.g. `python3 -c` opening with `r+` and
`f.truncate()`, as used for this fix), or just plan for the container
restart from the start instead of assuming `validate` + `reload` alone is
enough for a bind-mounted single file that was edited via `sed -i`/most
editors' default "safe save" (atomic rename) behavior.

## DB dashboard (Studio)

`pharmshift-studio` + `pharmshift-meta` run for local Table Editor / SQL
Editor access only — no Auth/Storage/Logs (those containers don't exist in
this trimmed stack). Deliberately **not** routed through Kong/Caddy, no
DNS, no public exposure: `studio` binds to `127.0.0.1:3000` on the VPS host
only. Reach it with:

```bash
ssh -i ~/.ssh/pharmshift_hostinger_vps -L 3000:localhost:3000 codex@187.77.114.175
```

then open `http://localhost:3000` on your own machine. Close the SSH
session to close access — nothing is listening on the public interface.

## Known gaps (not yet set up for this VPS in general)

- **No backup strategy configured** for anything on this VPS (not the pharmshift Postgres data volume, not `/etc`, nothing) — worth deciding before this box holds more than one project's data.
- No monitoring/alerting (no uptime check, no disk/memory alert) beyond `fail2ban` for SSH.
