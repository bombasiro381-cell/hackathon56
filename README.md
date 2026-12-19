# Night Shift

**Night Shift** is an autonomous AI on-call engineer built on **Sentry** and **Convex**. When an app breaks at 3am, Night Shift filters out repeat noise using Drain-style template clustering (TypeScript port), diagnoses and patches with Mastra, verifies the fix in an isolated Daytona sandbox, and opens a GitHub Pull Request with a Slack alert—all tracked on a live Convex timeline.

## Why Night Shift vs. Sentry Seer?
1. **Noise-gated before waking the LLM:** Drain-style template clustering groups recurring errors into a single issue card (`0 pages`) and wakes the agent only on the first occurrence of a new error type (`rarityScore = 1.00`).
2. **Verified in a real sandbox before opening a PR:** Daytona clones the target repo, runs `npm test` (or `npm run build`), applies the patch, and only opens a PR if verification passes. (Repos with only `node --check` syntax checks are marked `unverified` and never open a PR.)
3. **Monitors itself:** Night Shift reports its own frontend errors to Sentry via `@sentry/react`.

## Stack
- **Sentry (`@sentry/react` & `POST /sentry-webhook`):** Ingests error payloads/stack traces and monitors Night Shift itself.
- **Drain-style clustering (`convex/drain3.ts`):** TypeScript port of Drain-style log template mining and rarity scoring.
- **Convex (`convex/`):** Realtime backend storing templates, grouped incidents, per-issue Auto-Fix jobs, and live timeline state.
- **Mastra (`@mastra/core/agent`):** Generates root-cause diagnosis and a `git apply` unified diff (with automatic 1-retry diff repair if `git apply` fails).
- **Daytona (`@daytonaio/sdk`):** Spins up an ephemeral sandbox, clones `TARGET_REPO_URL`, reproduces the failure, applies the patch, and runs verification.
- **GitHub & Slack (`convex/pipeline.ts`):** Opens Pull Requests directly via GitHub REST API (`GITHUB_TOKEN`) and posts alerts via Slack Incoming Webhook (`SLACK_WEBHOOK_URL`).
- **Optional (simulated fallback unless keys are set):** Supermemory (`SUPERMEMORY_API_KEY`), Firecrawl (`FIRECRAWL_API_KEY`), Composio (`COMPOSIO_API_KEY`).

## Local Setup
```bash
npm install
npx convex dev
npm run dev
```

Set these in `.env.local` (frontend) or `npx convex env set` (backend):
- `.env.local`: `VITE_SENTRY_DSN`, `VITE_CONVEX_URL`, `VITE_CONVEX_SITE_URL`
- Convex env: `GROQ_API_KEY` (or `OPENAI_API_KEY`), `DAYTONA_API_KEY`, `TARGET_REPO_URL`, `GITHUB_TOKEN`, `GITHUB_REPO`, `SLACK_WEBHOOK_URL`
