# Night Shift — Build Log

Day-by-day engineering log from `bombasiro381-cell/hackathon56` (12 commits) and target repo `bombasiro381-cell/winit` (`1b22e77`).

## Dec 15 — Scaffold (`7a7ac36`, `7b6fcc1`)
- **Built:** Initialized the Convex + React/Vite app and cleaned `node_modules` out of git tracking.

## Dec 17 — Initial Pipeline & Target Repo (`2117f0b`, `winit@1b22e77`)
- **Built:** Implemented the Drain-style template clustering engine (`convex/drain3.ts`), Convex schema/mutations, Mastra diagnosis agent, Daytona verification runner, and created `bombasiro381-cell/winit` with a real `TypeError` bug in `src/billing/checkout.js` (`applyPromo`) and `node --test` suite.
- **What was simulated:** Early fallback paths returned simulated Supermemory, Firecrawl, and Composio responses when API keys were absent.

## Dec 19 — Cloud Deployment, Real Keys & Fixing What Broke (`1913b54` → `e98228d`)
- **What broke:**
  1. Cloud Convex (`jovial-anaconda-442`) had no live API keys set, so the deployed app ran on simulated paths.
  2. Cloning large repos (`www`) timed out in Daytona sandboxes, and bulk-running sandboxes collided.
  3. Drain-style clustering initially escalated the first 3 occurrences (`>= 0.45`) instead of 1.
  4. Real Sentry Service Hook payloads put stack frames under `entries` / `exception.values` and signed via `x-servicehook-signature`, causing `extractSentryPayload` to miss `src/billing/checkout.js` and unsigned requests to slip through.
- **What we fixed:**
  - Deployed live keys to `jovial-anaconda-442` and Netlify (`772e86d`), added per-issue sequential Auto-Fix + custom repo tester (`fb49f06`).
  - Changed rarity threshold to escalate **only** occurrence #1 (`0.85`), added Mastra `git apply` diff-retry on failure (`5f98cf9`).
  - **Removed unconfigured tool claims:** Dropped Supermemory, Firecrawl, and Composio from the active pipeline and replaced fake demo mode with a labeled Dec 19 real-run replay (`f753865`).
  - Added HMAC-SHA256 `sentry-hook-signature` / `x-servicehook-signature` verification (`401` on invalid), automatic pipeline trigger on Sentry webhooks, 10-minute live rate limit (`e6802aa`), and `entries` stacktrace parsing (`e98228d`).

## Dec 20 — Proof in Slack, Metric Alignment & Final Demo (`c5f8975`, `d6d0b6a`)
- **Built:** Added Daytona `node --test` before/after proof (`1 fail → 1 pass`), silenced noise count (`49`), and `Night Shift` identity to Slack alerts; aligned `README.md` to match the live dashboard (**51 errors → 1 agent run, 1 verified PR**); closed duplicate PRs `#1`–`#10` on `winit`, leaving [winit#11](https://github.com/bombasiro381-cell/winit/pull/11) open.

### 2026-12-20 - hardening pass
PR body now uses the `git diff` captured inside Daytona (`appliedDiff`). Verification fails closed: PR requires the suite to fail before the patch and pass after, missing Daytona/LLM/GitHub config no longer yields a "verified" result, before/after counts are parsed from full output, and patched paths are validated before use in shell commands. Clustering is strict (no 50% fuzzy merge) so different bugs of one error class are not silenced. Removed unused Supermemory/Firecrawl/Composio UI and dependencies. Recorded-replay constants now match `winit#11`. Added `npm test` unit tests for `convex/drain3.ts`. Connected GitCafe (`https://git.cafe/bombasiro381-cell/winit`) as a verified repo mirror in `convex/pipeline.ts` and `src/App.tsx`.
