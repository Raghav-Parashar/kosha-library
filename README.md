# Kosha Library · कोश

An AI-assisted library system that opens like a book. Search a large catalogue instantly, ask a librarian that only answers from the catalogue, and stamp your own hold slips. Librarians scan an ISBN to catalogue a book and see what to buy next.

Status: early build. See [docs/DESIGN.md](docs/DESIGN.md) for the design and [the system spec](docs/superpowers/specs/2026-12-09-kosha-library-design.md) for architecture.

## Develop

Requires Node 24 and pnpm 11.

```bash
pnpm install
pnpm dev
```

Copy `.env.example` to `apps/web/.env.local` to enable databases and AI providers; everything is optional for UI work.

## Backend

The circulation and discovery databases, domain rules, demo seed and `/api/v1` API are described in [docs/backend.md](docs/backend.md). For a local Postgres with pgvector in Docker, one command:

```bash
pnpm db:up
```

Then set the database URLs in `apps/web/.env.local` (see docs/backend.md) and run `pnpm db:migrate && pnpm db:seed`. Tests need no server: `pnpm test` uses PGlite.

To fill the discovery database with Open Library facts, run `pnpm pipeline:import` (about seven minutes, one request a second). Semantic search, email notices and shared rate limits are off until their free-tier keys are set; docs/backend.md says which.
