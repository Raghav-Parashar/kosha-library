# Deploying Kosha at ₹0

Two ways: Vercel with Neon (the plan in the spec), or the Docker image with any Postgres 17 that has pgvector. Accounts and keys are yours to create; nothing here needs a card.

## What the free tiers allow

Checked on 25 December 2026 on each provider's own pages. Check again before relying on one.

| Service | Used for | Free allowance |
|---|---|---|
| Vercel Hobby | The site and API | 1M function calls, 4 CPU-hours, 100 GB transfer a month; the site pauses past that. Cron runs at most once a day, at any minute within the hour. Read Vercel's fair-use page first if this is more than a demo. |
| Neon Free | Both databases, one project each | 1 GB and 100 compute-hours a project a month, 5 GB transfer. It sleeps after 5 idle minutes, so the first visit after a pause is slower. |
| Upstash Redis | Shared rate limits and recent answers (optional) | 500,000 commands a month, one database |
| Resend | Email: notices, address confirmation, password links (optional) | 100 emails a day, 3,000 a month |
| Cloudflare Workers AI | Search by meaning, last-choice model (optional) | 10,000 neurons a day |
| Google Gemini | Model (optional) | Flash-Lite is free of charge, and Google uses what is sent to improve its products |
| Sentry Developer | Error reports (optional) | 5,000 errors a month, one user (checked 26 December 2026) |
| Langfuse Hobby | Librarian traces (optional) | 50,000 units a month, kept 30 days (checked 26 December 2026) |
| Groq | Model (optional) | Its public table gives 10 requests a minute and 100 a day for `qwen/qwen3.8-27b`, but doesn't say this is the free plan. Your limits are in the Groq console. |

The site works with only the first two. Without a model key the librarian answers from its template; without the others, rate limits are per server and notices wait in the outbox.

## Vercel and Neon

1. In Neon, make two projects, `kosha-circulation` and `kosha-discovery`, both in **AWS Singapore** (`aws-ap-southeast-1`): it is Neon's nearest region to India, and `apps/web/vercel.json` runs the site beside it (`sin1`). If you pick another region, change `regions` to match. A Neon project's region can't be changed later. Copy each project's **pooled** connection string for the site and its **direct** one for the migration.
2. From your own machine, migrate and seed. Put the direct strings in the environment for these commands only:

```bash
DATABASE_URL_CIRCULATION='<direct>' DATABASE_URL_DISCOVERY='<direct>' pnpm db:migrate
```

```bash
DATABASE_URL_CIRCULATION='<direct>' DATABASE_URL_DISCOVERY='<direct>' DEMO_ANCHOR="$(date +%F)" pnpm db:seed
```

3. In Vercel, import the repository and set **Root Directory** to `apps/web`. Leave "Include files outside the root directory" on: the workspace packages live there. `apps/web/vercel.json` adds the two daily jobs.
4. Set these variables for Production, before the first deploy:

| Variable | Value |
|---|---|
| `DATABASE_URL_CIRCULATION`, `DATABASE_URL_DISCOVERY` | the pooled strings |
| `ENABLE_EXPERIMENTAL_COREPACK` | `1`, so Vercel uses the pnpm version this repository pins; otherwise it picks an older one |
| `BETTER_AUTH_SECRET` | `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | your own domain, with `https://`. Leave it out on a `vercel.app` address: the site finds its own (keep "Enable access to System Environment Variables" on) |
| `KOSHA_DEMO_MODE` | `true` for the persona demo |
| `DEMO_ANCHOR` | `today`, so the nightly reset keeps the demo's dates current |
| `CRON_SECRET` | another `openssl rand -base64 32`; Vercel sends it with the daily jobs |

5. Deploy, then check it from your machine:

```bash
pnpm deploy:check https://your-site.vercel.app
```

6. Add any optional keys from [backend.md](backend.md#environment) and redeploy.

Preview deployments have no database unless you give the Preview environment its own variables. Don't point them at the production databases: previews share them with every visitor.

**The nightly reset wipes the demo library's loans, holds and fines.** For a real library, remove the `demo-reset` line from `vercel.json` and leave `KOSHA_DEMO_MODE` unset. Add your own library as below: the demo library itself takes no registrations.

Vercel's free plan runs a job at any minute within its hour. The reset is set for 19:35 UTC, so it always lands after midnight in India and the demo's "today" is right. In practice a job can start up to an hour after its time (a reset seen on 29 December ran at 20:31), so the daily job is set for 21:05, clear of the reset.

## More than one library

One deployment can serve several, each at its own address:

```bash
DATABASE_URL_CIRCULATION='<direct>' pnpm library:add --slug=north --name="North Campus Library" --admin="Asha Rao"
```

It prints the first admin's card number and a one-time setup code. Keep that line: the code is not stored, and it lasts 7 days.

Then point `north.example.org` at the site, set `KOSHA_LIBRARY_HOSTS=north.example.org=north` and redeploy (it is read while building). The new library starts empty, with starter loan rules. The library's address opens on its own cover. The admin opens `north.example.org/sign-in?setup`, chooses a password, registers staff and members on the Members page, and catalogues books by ISBN or MARC file. [How sign-in works](backend.md#signing-in).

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

- `pnpm deploy:check <address>` passes. It signs in as Aisha and asks one question; it borrows and reserves nothing.
- Open the cover, enter as Aisha, ask "Is Klara and the Sun available?"
- As Ravi, open Scan on a phone. The camera needs HTTPS.
