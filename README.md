<p align="center">
  <img src="icon.png" alt="" width="96" height="96">
</p>

# Mochi

<p align="center">
  <a href="https://mochi.software/discord"><img src="https://img.shields.io/badge/Discord-Join%20the%20community-5865F2?logo=discord&logoColor=white" alt="Join the Mochi Discord"></a>
  <a href="https://mochi.software"><img src="https://img.shields.io/badge/Docs-mochi.software-EC4899" alt="Documentation"></a>
  <a href="https://cloud.mochi.software"><img src="https://img.shields.io/badge/Cloud-cloud.mochi.software-EC4899" alt="Mochi Cloud"></a>
</p>

Self-hosted analytics for Discord bots: command usage, server growth, and bot
health in one dashboard.

Full documentation: **[mochi.software](https://mochi.software)**

Don't want to self-host? A cloud-hosted instance is available at
**[cloud.mochi.software](https://cloud.mochi.software)**.

## Features

- Privacy-friendly analytics with salted user-id hashing
- Command usage, success rate, latency, and unique-user metrics
- Guild growth and churn tracking, with previous-period comparison
- Custom events with metadata and a per-event meta explorer
- Error tracking: error events, failing commands, affected users
- Health dashboard: per-shard status, gateway ping, uptime
- Discord webhook alerts (offline, error spikes, server drops) and a weekly digest
- Realtime activity feed
- Public read-only share links, README badges, and embeddable widgets
- CSV/JSON exports and a read-only stats API
- Per-bot API keys, retention settings, and salt rotation

## Self-Hosting

See the [self-hosting guide](https://mochi.software/self-hosting).

```sh
POSTGRES_PASSWORD=... CLICKHOUSE_PASSWORD=... \
docker compose -f docker/docker-compose.yml up -d
```

Docker image:

```text
ghcr.io/mochi-analytics/mochi
```

## Cloud Mode

We run a hosted, multi-tenant instance at
**[cloud.mochi.software](https://cloud.mochi.software)** — sign up there to use
Mochi without hosting it yourself.

To run your own shared instance, set `MOCHI_CLOUD=1`:

- `/signup` uses Discord OAuth and requires Discord to report a verified,
  unique email address (new accounts get the `user` role; the operator's
  admin account still comes from first-run `/setup`)
- each non-admin account is limited to 1 owned bot and 1 owned team
- data retention is capped at 183 days (half a year) for non-admin accounts
- login and Discord OAuth are rate-limited per IP in Postgres and protected
  by Cloudflare Turnstile

Self-hosted instances are unaffected: signups stay closed and no quotas,
caps, or rate limits apply.

The cloud branch has a dedicated Coolify Compose stack that builds the current
checkout, enables cloud mode, and publishes the app on port 3000 by default.
Coolify generates and persists separate 64-character passwords for Postgres
and ClickHouse through its `SERVICE_PASSWORD_64_*` magic variables.

### Custom domains

Cloud users can serve a bot's public status page from their own subdomain
(`status.theirbot.com`). TLS for hostnames we don't own is delegated to
Cloudflare for SaaS: Cloudflare terminates the certificate and forwards to the
existing origin with the original `Host` header, and `middleware.ts` routes on
that header.

One-time infrastructure, on the Cloudflare zone for the apex domain:

1. Enable **Custom Hostnames** and designate the fallback origin (a proxied
   record pointing at the server the app already runs on).
2. Add a wildcard record `*.status-pages.mochi.software` → fallback origin.
   Each claim gets its own label under it, and that label is the ownership
   proof.
3. Mint an API token with **Zone → SSL and Certificates → Edit** on that zone;
   that permission covers custom hostnames.

The reverse proxy also has to accept hostnames it has no route for. Cloudflare
opens the origin connection with both the `Host` header *and* the SNI set to the
customer's hostname, so a proxy that routes by `Host` (Coolify's Traefik, for
one) answers 404 before the app is reached. Give the app container a catch-all
router at the lowest priority — the specific per-domain router still wins for
the app's own hostnames:

```yaml
labels:
  # Matches every host; priority 1 keeps it below the per-domain routers, which
  # Coolify generates with longer (higher-priority) rules. `PathPrefix` rather
  # than `HostRegexp` so the rule carries no `$` for Compose to interpolate.
  - traefik.http.routers.mochi-catchall.rule=PathPrefix(`/`)
  - traefik.http.routers.mochi-catchall.priority=1
  - traefik.http.routers.mochi-catchall.entrypoints=https
  - traefik.http.routers.mochi-catchall.tls=true
  - traefik.http.routers.mochi-catchall.service=mochi-catchall
  - traefik.http.services.mochi-catchall.loadbalancer.server.port=3000
```

Coolify keeps these: its compose parser reads each service's labels, normalizes
them, and only ever *merges* its own generated labels on top — its routers are
named after the resource UUID, so they never collide with `mochi-catchall`.

Since no certificate on the origin can ever match a customer's hostname, the
zone's origin encryption mode must be **Full**, not Full (strict) — the proxy's
default certificate is what answers that SNI. Unknown hosts that reach the app
this way get a 404 from the middleware, and the router can be narrowed further
with a Traefik `IPAllowList` middleware limited to Cloudflare's ranges.

Leave HSTS off for the zone — the certificates cover hostnames we don't own,
and an HSTS header would outlive a customer's decision to stop pointing their
domain at us.

Then set on the app container:

| Variable | Purpose |
|---|---|
| `CUSTOM_DOMAINS` | `1` = verify, provision, and re-check domains every 5 minutes |
| `APP_DOMAINS` | comma-separated hostnames the app answers on, e.g. `cloud.mochi.software` — every other `Host` is treated as a customer domain |
| `CUSTOM_DOMAIN_EDGE_DOMAIN` | the wildcard zone, e.g. `status-pages.mochi.software` |
| `CLOUDFLARE_ZONE_ID` | zone the custom hostnames are created in |
| `CLOUDFLARE_API_TOKEN` | token from step 3 |

Without `CUSTOM_DOMAIN_EDGE_DOMAIN` the feature is off and the settings panel
is hidden. Without the Cloudflare credentials claims still verify by DNS but
stop at `verified`, waiting for a certificate — useful for staging.

To render or run this stack outside Coolify, supply those two variables
yourself:

```sh
SERVICE_PASSWORD_64_POSTGRES=... SERVICE_PASSWORD_64_CLICKHOUSE=... \
docker compose --project-directory . -f docker/docker-compose.cloud.yml up -d --build
```

Set `MOCHI_PORT` to publish a different host port.

Cloud mode also requires a Discord application and a free Cloudflare
Turnstile widget. Add this exact redirect URL to the Discord application's
OAuth2 redirects, then provide all five values to the cloud stack:

```sh
DISCORD_CLIENT_ID=...
DISCORD_CLIENT_SECRET=...
DISCORD_REDIRECT_URI=https://your-domain.example/api/auth/discord/callback
TURNSTILE_SITE_KEY=...
TURNSTILE_SECRET_KEY=...
```

The Turnstile widget must allow the hostname serving Mochi. Password login is
kept for the operator and accounts created before Discord OAuth was enabled;
new cloud accounts are OAuth-only.

## Instrumentation

- [discord.js SDK](https://mochi.software/sdks/discordjs)
- [discord.py SDK](https://mochi.software/sdks/discordpy)
- [discordgo SDK](https://mochi.software/sdks/go)
- [Raw ingest API](https://mochi.software/ingest-api) - for any other language

All SDKs: [mochi.software/sdks](https://mochi.software/sdks)

## Community

Questions, bug reports, or feature ideas? Join the
[Mochi Discord](https://mochi.software/discord) — the fastest way to get help and
talk to the people building Mochi. You can also
[open an issue](https://github.com/mochi-analytics/mochi/issues).

## Development

Requirements: Node 20+, pnpm, Docker.

```sh
pnpm install
pnpm db:up
pnpm --filter @mochi/web db:migrate
pnpm --filter @mochi/web ch:migrate
pnpm dev
```

Optional demo data:

```sh
pnpm --filter @mochi/web seed
```

## Layout

- `apps/web` - Next.js dashboard, management API, ingest API
- `docker/` - Dockerfile and Docker Compose files

## Help wanted: a better logo

The mascot above was drawn by a developer, not a designer, and it shows. It is
a placeholder, and we would love for someone to replace it.

If you would like to take a pass at it, open an issue or a PR. Roughly what
we're after:

- Reads clearly at 16x16 (favicon) as well as at full size
- Works on both light and dark backgrounds
- An SVG source, ideally one that themes through CSS custom properties the way
  [`apps/web/src/app/icon.svg`](apps/web/src/app/icon.svg) does
- Keeps the general spirit: a soft, round, friendly rice cake

The current icon lives at `apps/web/src/app/icon.svg`. The PNGs at the repo root
are rasterized from it by `apps/web/scripts/export-icon.mjs`.

Contributions are credited, and by opening a PR you agree to license the artwork
to the project under the same terms as the rest of the branding.

## License

Mochi is licensed under `AGPL-3.0-or-later`. See [LICENSE](./LICENSE).

The Mochi name, logos, and project branding are not licensed under this
software license. They may not be used to imply endorsement or to operate a
confusingly similar hosted service.
