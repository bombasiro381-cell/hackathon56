# Hackathon log

- **Project:** Night Shift
- **Event:** Build Break
- **What it does:** Autonomous AI on-call engineer that catches Sentry errors, filters noise with Drain3 rarity scoring, recalls past fixes with Supermemory, fetches docs with Firecrawl, diagnoses with Mastra, verifies fixes in Daytona, and opens PRs and Slack alerts via Composio.
- **Live app:** https://night-shift-oncall.netlify.app
- **Repo:** https://github.com/bombasiro381-cell/hackathon56
- **Frontend:** Netlify
- **Convex deployment:** https://jovial-anaconda-442.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, daytona, composio, mastra, supermemory, sentry
- **Convex features:** schema, tables, indexes, queries, mutations, actions, HTTP actions, scheduled functions, realtime queries
- **Auth:** none
- **AI models:** groq/openai/gpt-oss-120b, openai/gpt-4o-mini
- **Started:** 2026-12-15T13:47:45Z
- **Last updated:** 2026-12-19T12:02:00Z

## Partner evidence

- **Convex:** schema, template/incident tables, HTTP webhook endpoint, scheduled pipeline, actions, realtime queries, and mutations (`convex/schema.ts`, `convex/incidents.ts`, `convex/http.ts`, `convex/pipeline.ts`, `src/main.tsx`)
- **Firecrawl:** `@mendable/firecrawl-js` documentation lookup in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`; simulated fallback when `FIRECRAWL_API_KEY` is unset)
- **Daytona:** `@daytonaio/sdk` sandbox reproduction and test verification in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`)
- **Composio:** `@composio/core` GitHub PR creation and Slack notification in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`; simulated fallback when `COMPOSIO_API_KEY` or `GITHUB_REPO` is unset)
- **Mastra:** `@mastra/core/agent` diagnosis and patch generation in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`)
- **Supermemory:** `supermemory` past-incident recall and verified-fix indexing in `convex/pipeline.ts` (`package.json`, `convex/pipeline.ts`; simulated fallback when `SUPERMEMORY_API_KEY` is unset)
- **Sentry:** client error monitoring with `Sentry.ErrorBoundary` and `Sentry.captureException` (`src/main.tsx`, `src/App.tsx`, `package.json`)

## Log

### 2026-12-15 - 7b6fcc1
Scaffolded a React + Vite + Convex app. Defined a `tasks` table with `text` and
`isCompleted` fields. Added `get` query, `add` and `toggle` mutations. Wired
`ConvexProvider` into the React root and rendered the task list in `App.tsx`.
Fixed `.gitignore` so `node_modules` is excluded from tracking.
Convex features: schema, tables, queries, mutations (`convex/schema.ts`, `convex/tasks.ts`, `src/main.tsx`).

### 2026-12-16 - working tree
Built the Night Shift autonomous on-call pipeline and live dashboard. Added
Drain3 rarity scoring, automatic Convex scheduler wakeup on rare errors,
Supermemory incident recall and fix indexing, Firecrawl docs lookup, Mastra
diagnosis and unified diff generation (`groq/openai/gpt-oss-120b`), live
Daytona sandbox test verification against `night-shift-demo-target`, Composio
PR/Slack delivery, `README.md`, and incremental TypeScript configs
(`convex/schema.ts`, `convex/drain3.ts`, `convex/incidents.ts`,
`convex/http.ts`, `convex/pipeline.ts`, `src/main.tsx`, `src/App.tsx`,
`src/index.css`, `tsconfig.json`, `convex/tsconfig.json`, `README.md`).

### 2026-12-17 - working tree
Redesigned the dashboard in a Neo-Brutalist theme and added direct GitHub REST
API PR creation plus Slack webhook support in `convex/pipeline.ts`. Verified a
live end-to-end PR (`bombasiro381-cell/winit#1`) after Mastra diagnosis and
Daytona sandbox tests passed (`src/App.tsx`, `src/index.css`, `index.html`,
`convex/pipeline.ts`).

### 2026-12-19 - working tree
Revamped the UI with a Bandit-inspired split hero, 2x2 KPI bento with noise
reduction meter, filter pills, sticky webhook/agent-onboarding sidebar, and a
dedicated About page. Deduplicated incident ingestion to one grouped card per
Drain3 template, moved Daytona Auto-Fix to a per-issue button with automatic
`npm test` -> `npm run build` -> `node --check` fallback, improved noise-burst
wording, and verified live GitHub PR + real Slack Incoming Webhook alerts
(`bombasiro381-cell/www#4`, `ai1` Slack workspace). Deployed the Convex backend
(`jovial-anaconda-442.convex.cloud`) and published the Vite frontend to Netlify
(`https://night-shift-oncall.netlify.app`, `netlify.toml`, `.gitignore`). Added
a `Custom repo / bug` drawer so judges can test any public GitHub repo or
error payload directly (`convex/schema.ts`, `convex/incidents.ts`,
`convex/pipeline.ts`, `src/App.tsx`, `src/index.css`).
