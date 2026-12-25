# Deploying Kosha at ₹0

Two ways: Vercel with Neon (the plan in the spec), or the Docker image with any Postgres 17 that has pgvector. Accounts and keys are yours to create; nothing here needs a card.

## What the free tiers allow

Checked on 25 December 2026 on each provider's own pages. Check again before relying on one.

| Service | Used for | Free allowance |
|---|---|---|
| Vercel Hobby | The site and API | 1M function calls, 4 CPU-hours, 100 GB transfer a month; the site pauses past that. Cron runs at most once a day, at any minute within the hour. Read Vercel's fair-use page first if this is more than a demo. |
| Neon Free | Both databases, one project each | 1 GB and 100 compute-hours a project a month, 5 GB transfer. It sleeps after 5 idle minutes, so the first visit after a pause is slower. |
| Upstash Redis | Shared rate limits (optional) | 500,000 commands a month, one database |
| Resend | Email notices (optional) | 100 emails a day, 3,000 a month |
| Cloudflare Workers AI | Search by meaning, last-choice model (optional) | 10,000 neurons a day |
| Google Gemini | Model (optional) | Flash-Lite is free of charge, and Google uses what is sent to improve its products |
| Groq | Model (optional) | Its public table gives 10 requests a minute and 100 a day for `qwen/qwen3.8-27b`, but doesn't say this is the free plan. Your limits are in the Groq console. |

The site works with only the first two. Without a model key the librarian answers from its template; without the others, rate limits are per server and notices wait in the outbox.

## Vercel and Neon

1. In Neon, make two projects, `kosha-circulation` and `kosha-discovery`, close to your Vercel region. Copy each project's **pooled** connection string for the site and its **direct** one for the migration.
2. From your own machine, migrate and seed. Put the direct strings in the environment for these commands only:

```bash
DATABASE_URL_CIRCULATION='<direct>' DATABASE_URL_DISCOVERY='<direct>' pnpm db:migrate
```

```bash
DATABASE_URL_CIRCULATION='<direct>' DATABASE_URL_DISCOVERY='<direct>' DEMO_ANCHOR="$(date +%F)" pnpm db:seed
```

3. In Vercel, import the repository and set **Root Directory** to `apps/web`. `apps/web/vercel.json` adds the two daily jobs.
4. Set these variables for Production:

| Variable | Value |
|---|---|
| `DATABASE_URL_CIRCULATION`, `DATABASE_URL_DISCOVERY` | the pooled strings |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | the site's address, with `https://` |
| `KOSHA_DEMO_MODE` | `true` for the persona demo |
| `DEMO_ANCHOR` | `today`, so the nightly reset keeps the demo's dates current |
| `CRON_SECRET` | another `openssl rand -base64 32`; Vercel sends it with the daily jobs |

5. Deploy, then add any optional keys from [backend.md](backend.md#environment) and redeploy.

**The nightly reset wipes the demo library's loans, holds and fines.** For a real library, remove the `demo-reset` line from `vercel.json` and leave `KOSHA_DEMO_MODE` unset.

## Docker

```bash
docker build -t kosha .
```

The image holds only the built server: no source, no `.env` file, not run as root. Migrate and seed first (step 2 above), then:

```bash
docker run -p 3000:3000 -e DATABASE_URL_CIRCULATION -e DATABASE_URL_DISCOVERY -e BETTER_AUTH_SECRET -e BETTER_AUTH_URL -e KOSHA_DEMO_MODE=true kosha
```

Each `-e NAME` passes that variable from your shell. Put a proxy that adds HTTPS in front of it, and call `GET /api/v1/internal/daily` once a day with `Authorization: Bearer $CRON_SECRET`.

## After deploying

- `/api/v1/health` says `"database": "ok"`.
- Open the cover, enter as Aisha, ask "Is Klara and the Sun available?"
- As Ravi, open Scan on a phone. The camera needs HTTPS.
