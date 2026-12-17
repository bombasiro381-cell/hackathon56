# Night Shift

**Night Shift** is an autonomous AI on-call engineer that runs on **Sentry**. When an app breaks at 3am, Night Shift filters out repeat noise using Drain3 rarity scoring, recalls past fixes with Supermemory, pulls library docs with Firecrawl, diagnoses and patches with Mastra, verifies the fix in a Daytona sandbox, and opens a GitHub PR with a Slack alert via Composio—all tracked on a live Convex timeline.

## Why Night Shift vs. Sentry Seer?
1. **Noise-gated before waking the LLM:** Drain3 log template clustering & rarity scoring filters out repeated known errors (`0 pages`), waking the agent only on new or rare anomalies (`rarityScore >= 0.45`).
2. **Verified in a real sandbox before opening a PR:** Daytona clones the target repo, reproduces the failing test, applies the patch, and only opens a PR if tests pass.
3. **Remembers across incidents:** Supermemory recalls past verified fixes so recurring patterns resolve faster.
4. **Monitors itself:** Night Shift reports its own frontend errors to Sentry via `@sentry/react`.

## Partner Stack
- **Sentry (`@sentry/react` & `POST /sentry-webhook`):** Ingests error payloads/stack traces and monitors Night Shift itself.
- **Convex (`convex/`):** Realtime backend storing Drain3 templates, incidents, scheduled pipeline jobs, and live timeline state.
- **Supermemory (`supermemory`):** Searches past incidents before diagnosis and indexes verified fixes after Daytona passes.
- **Firecrawl (`@mendable/firecrawl-js`):** Searches documentation for the failing error/library context.
- **Mastra (`@mastra/core/agent`):** Generates root-cause diagnosis and a `git apply`-compatible unified diff.
- **Daytona (`@daytonaio/sdk`):** Spins up an ephemeral sandbox, clones `TARGET_REPO_URL`, reproduces the failure, applies the patch, and runs `npm test`.
- **Composio (`@composio/core`):** Opens the GitHub PR and posts the incident summary to Slack.

## Local Setup
```bash
npm install
npx convex dev
npm run dev
```

Set these optional keys in `.env.local` (frontend) or `npx convex env set` (backend) to switch stages from `simulated` to `live`:
- `.env.local`: `VITE_SENTRY_DSN`
- Convex env: `GROQ_API_KEY` (or `OPENAI_API_KEY`), `DAYTONA_API_KEY`, `TARGET_REPO_URL`, `SUPERMEMORY_API_KEY`, `FIRECRAWL_API_KEY`, `COMPOSIO_API_KEY`, `GITHUB_REPO`, `SLACK_CHANNEL`
