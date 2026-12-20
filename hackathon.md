# Hackathon log

- **Project:** Night Shift
- **Event:** Build Break
- **What it does:** Autonomous AI on-call engineer that catches Sentry errors, filters repeat noise with Drain-style template clustering, diagnoses with Mastra, verifies fixes in Daytona, and opens GitHub PRs and Slack alerts.
- **Live app:** https://night-shift-oncall.netlify.app
- **Repo:** https://github.com/bombasiro381-cell/hackathon56
- **Frontend:** Netlify
- **Convex deployment:** https://jovial-anaconda-442.convex.cloud
- **Components:** none
- **Partner stack:** convex, daytona, mastra, sentry
- **Convex features:** schema, tables, indexes, queries, mutations, actions, HTTP actions, scheduled functions, realtime queries
- **Auth:** none
- **AI models:** groq/openai/gpt-oss-120b, openai/gpt-4o-mini
- **Started:** 2026-12-15T13:47:45Z
- **Last updated:** 2026-12-19T17:32:00Z

## Partner evidence

- **Convex:** schema, template/incident tables, HTTP webhook endpoint, scheduled pipeline, actions, realtime queries, and mutations (`convex/schema.ts`, `convex/incidents.ts`, `convex/http.ts`, `convex/pipeline.ts`, `src/main.tsx`)
- **Daytona:** `@daytonaio/sdk` sandbox reproduction and test verification in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`; verified live on `winit#7`, Sandbox `126a75dd-00e7-4147-83bd-3a1897123895`; submitted example run is `winit#11`)
- **Mastra:** `@mastra/core/agent` diagnosis and patch generation in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`)
- **Sentry:** client error monitoring with `Sentry.ErrorBoundary` and `Sentry.captureException` (`src/main.tsx`, `src/App.tsx`, `package.json`) and live webhook ingestion (`NIGHT-SHIFT-1` / `6084d5b370e547289c2aeaef4efdad5a`)

## Log

### 2026-12-15 - 7b6fcc1
Scaffolded a React + Vite + Convex app. Defined a `tasks` table with `text` and
`isCompleted` fields. Added `get` query, `add` and `toggle` mutations. Wired
`ConvexProvider` into the React root and rendered the task list in `App.tsx`.
Fixed `.gitignore` so `node_modules` is excluded from tracking.
Convex features: schema, tables, queries, mutations (`convex/schema.ts`, `convex/tasks.ts`, `src/main.tsx`).

### 2026-12-16 - working tree
Built the Night Shift autonomous on-call pipeline and live dashboard. Added
Drain-style rarity scoring, automatic Convex scheduler wakeup, Mastra diagnosis
and unified diff generation (`groq/openai/gpt-oss-120b`), live Daytona sandbox
test verification, `README.md`, and incremental TypeScript configs
(`convex/schema.ts`, `convex/drain3.ts`, `convex/incidents.ts`,
`convex/http.ts`, `convex/pipeline.ts`, `src/main.tsx`, `src/App.tsx`,
`src/index.css`, `tsconfig.json`, `convex/tsconfig.json`, `README.md`).

### 2026-12-17 - 1913b54
Redesigned the dashboard and added direct GitHub REST API PR creation plus
Slack webhook support in `convex/pipeline.ts`. Verified live end-to-end PRs
(`bombasiro381-cell/winit#1`, `bombasiro381-cell/www#1`, `www#3`, `www#4`) after
Mastra diagnosis and Daytona sandbox tests passed.

### 2026-12-19 - working tree
Deployed Convex backend (`jovial-anaconda-442.convex.cloud`) and Netlify
frontend (`https://night-shift-oncall.netlify.app`). Registered a real Sentry
service hook (`e4bddd8629fa4d1abb5404c8b9dc686d`) and verified real Sentry
webhook ingestion (`j57699r4mrfaqpsp1jg188mbzs8mcw1m`) plus a full live cloud
run (`winit#7`, Daytona Sandbox `126a75dd-00e7-4147-83bd-3a1897123895`, Slack
notified). Updated Drain-style gating to escalate only on occurrence #1,
marked `node --check` fallback as `unverified`, added 1-retry diff repair,
removed unconfigured Supermemory/Firecrawl/Composio claims, and replaced
simulated fallbacks with a labeled Dec 19 recorded real-run replay.
