# Kosha Library

AI-assisted library system that opens like a book. Demo: one college library (personas Aisha, member; Ravi, librarian) at ₹0/month on free tiers.

## Read first
- `docs/DESIGN.md` — UI spec ("Bookcloth and gilt"). It wins over any other design rule.
- `docs/design/motion-catalogue.md` — exact motion values; they live in one config file (`apps/web/src/design/motion.ts`). Reference implementation: https://claude.ai/artifact/91WeeiLhZnUYfU51BK3E33 (read it with the artifacts tool when porting).
- `docs/superpowers/specs/2026-12-09-kosha-library-design.md` — architecture, data, API, AI harness, guardrails.
- `apps/web/AGENTS.md` — Next.js 16 has breaking changes; read `node_modules/next/dist/docs/` before using an API.

## Layout
`apps/web` (Next.js 16, App Router, Hono API at `/api/v1`) · `packages/core` (domain rules, framework-free) · `packages/db` (Drizzle) · `packages/ai` (provider chain, librarian agent, guardrails) · `pipelines/` (local Open Library import/enrich/embed) · `legacy/` (old code, git-ignored, never copy from it).

## Commands
`pnpm dev` · `pnpm build` · `pnpm lint` (Biome) · `pnpm typecheck` · `pnpm test`

## Rules
- ₹0: only free tiers. No live LLM call may block a page; every AI path degrades to a template. Claude is used only when `ANTHROPIC_API_KEY` is set.
- The AI proposes, a person confirms. Never invent availability or wait times outside labelled demo data.
- Identity comes from the session `Actor`; see `.claude/claude-security-guidance.md`.
- After each UI step: screenshots at 1440px and 390px; check reduced motion and keyboard paths.
- Never commit `legacy/`, `.env*` (except `.env.example`), or downloaded data.
