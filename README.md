# Night Shift

**Night Shift** is an autonomous AI on-call engineer built on **Sentry** and **Convex**.

> Sentry already groups errors. Night Shift decides which ones deserve an agent run: **51 errors → 1 agent run, 1 verified PR**, and every PR is backed by a test that failed before the patch and passes after it.

## How It Works
1. **Sentry** catches a production crash and sends the stack trace via signed webhook (`sentry-hook-signature` HMAC-SHA256 verification).
2. **Drain-style template clustering (TypeScript port)** (`convex/drain3.ts`) masks variable tokens and wakes the agent only on the first occurrence of a new error type (`RARITY_THRESHOLD = 0.85`).
3. **Convex** (`convex/`) stores grouped incidents, enforces a 10-minute live-run rate limit (falling back to a labeled Dec 19 recorded replay), and streams every pipeline step to the UI.
4. **Mastra** (`@mastra/core/agent`, using **Groq** `groq/openai/gpt-oss-120b` as the model provider) diagnoses the root cause and generates a `git apply` unified diff (with automatic 1-retry diff repair).
5. **Daytona** (`@daytonaio/sdk`) clones the target repo into an isolated sandbox, verifies the test fails before the patch and passes after, and blocks PR creation if no test/build suite passes.
6. **GitHub & Slack** (`convex/pipeline.ts`) open a Pull Request via GitHub REST API and post an alert via Slack Incoming Webhook.

## Build Break Partner Stack
- **Sentry** (`@sentry/react` & signed `/sentry-webhook`)
- **Convex** (`convex/` backend, scheduler, HTTP actions, realtime queries)
- **Mastra** (`@mastra/core/agent`, model provider: Groq `openai/gpt-oss-120b`)
- **Daytona** (`@daytonaio/sdk` ephemeral sandbox verification)

## Local Setup
```bash
npm install
npx convex dev
npm run dev
```

Required environment variables:
- `.env.local`: `VITE_SENTRY_DSN`, `VITE_CONVEX_URL`, `VITE_CONVEX_SITE_URL`
- Convex env: `GROQ_API_KEY` (or `OPENAI_API_KEY`), `DAYTONA_API_KEY`, `TARGET_REPO_URL`, `GITHUB_TOKEN`, `GITHUB_REPO`, `SLACK_WEBHOOK_URL`, `SENTRY_WEBHOOK_SECRET`
