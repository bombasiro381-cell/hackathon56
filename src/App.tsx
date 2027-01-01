import { useState } from "react";
import * as Sentry from "@sentry/react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

function getWebhookUrl(): string {
  const siteUrl = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;
  if (siteUrl) return `${siteUrl}/sentry-webhook`;
  const convexUrl = (import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "";
  if (!convexUrl) return "https://<your-deployment>.convex.site/sentry-webhook";
  return `${convexUrl.replace(".convex.cloud", ".convex.site")}/sentry-webhook`;
}

const PIPELINE_STAGES = [
  {
    step: "01",
    name: "Sentry",
    role: "Error Ingestion & Self-Monitoring",
    detail:
      "Captures production exceptions, stack traces, breadcrumbs, and release metadata via webhook—and monitors Night Shift itself.",
  },
  {
    step: "02",
    name: "Drain-Style Clustering",
    role: "Rarity Gate & Noise Filter",
    detail:
      "Drain-style template clustering (TypeScript port) masks variable tokens (IDs, numbers, UUIDs, URLs) and wakes the agent only on the first occurrence of a new error type.",
  },
  {
    step: "03",
    name: "Convex",
    role: "Realtime Backend & Scheduler",
    detail:
      "Stores templates and incidents, schedules single-sandbox Daytona runs, and streams every step to the UI live.",
  },
  {
    step: "04",
    name: "Mastra",
    role: "Root-Cause Diagnosis & Patch",
    detail:
      "Runs the on-call agent over stack trace and release context to produce a concise diagnosis and unified diff (with 1-retry diff repair).",
  },
  {
    step: "05",
    name: "Daytona",
    role: "Ephemeral Sandbox Verification",
    detail:
      "Clones the repo, runs `npm test` (or `npm run build`), applies the patch, and verifies before any PR opens.",
  },
  {
    step: "06",
    name: "GitCafe & Slack",
    role: "Verified PR on GitCafe & Team Alert",
    detail:
      "Commits the verified patch and syncs the PR to GitCafe (https://git.cafe/bombasiro381-cell/winit), then notifies Slack.",
  },
];

export default function App() {
  const [page, setPage] = useState<"dashboard" | "about">("dashboard");
  const [feedFilter, setFeedFilter] = useState<"all" | "rare" | "noise">("all");
  const data = useQuery(api.incidents.list);
  const ingestDemoError = useMutation(api.incidents.ingestDemoError);
  const triggerNoiseBurst = useMutation(api.incidents.triggerNoiseBurst);
  const triggerAutoFix = useMutation(api.incidents.triggerAutoFix);
  const clearAll = useMutation(api.incidents.clearAll);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [sentryStatus, setSentryStatus] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const [showCustom, setShowCustom] = useState(false);
  const [customRepo, setCustomRepo] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [customStack, setCustomStack] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);

  const sentryConfigured = Boolean(import.meta.env.VITE_SENTRY_DSN);
  const webhookUrl = getWebhookUrl();

  const agentIntroPrompt = [
    "Connect this project to Night Shift (autonomous on-call triage):",
    `1. Webhook URL: ${webhookUrl}`,
    "2. Initialize @sentry/react or @sentry/node with SENTRY_DSN, release, and environment.",
    "3. In Sentry -> Settings -> Integrations -> Webhooks (or Issue Alerts), add the Webhook URL above.",
    "4. Point Night Shift's TARGET_REPO_URL and GITHUB_REPO env vars to this repo's GitHub URL.",
    "5. Testing workaround — you do NOT need to write a whole new test suite: Night Shift auto-detects `npm test` if present, falls back to `npm run build`, or runs `node --check` on patched files inside Daytona before opening a PR.",
  ].join("\n");

  async function handleCopyWebhook() {
    await navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  async function handleCopyPrompt() {
    await navigator.clipboard.writeText(agentIntroPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  }

  async function handleNoiseBurst() {
    setBusy(true);
    try {
      await triggerNoiseBurst({ count: 10 });
    } finally {
      setBusy(false);
    }
  }

  async function triggerRareBug() {
    setBusy(true);
    try {
      const code = Math.floor(Math.random() * 900) + 100;
      await ingestDemoError({
        message: `TypeError: Cannot read properties of undefined (reading 'discountCents') at checkout_${code}`,
        stackTrace: `TypeError: Cannot read properties of undefined (reading 'discountCents')\n  at applyPromo (src/billing/checkout.js:2:28)\n  Code:\n  1| export function applyPromo(order, promo) {\n  2|   return order.totalCents - promo.discountCents;\n  3| }`,
        release: "winit@1.0.0",
        environment: "production",
        level: "error",
      });
    } finally {
      setBusy(false);
    }
  }

  function triggerRealSentryException() {
    const err = new Error(
      `Night Shift test exception #${Math.floor(Math.random() * 1000)}`
    );
    const eventId = Sentry.captureException(err);
    setSentryStatus(
      sentryConfigured
        ? `Sent real event to Sentry (id: ${eventId})`
        : "VITE_SENTRY_DSN is not set in .env.local yet"
    );
  }

  const stats = data?.stats ?? {
    totalErrors: 0,
    filteredNoise: 0,
    rareIncidents: 0,
    prsOpened: 0,
    uniqueTemplates: 0,
  };

  const noiseReductionPct =
    stats.totalErrors > 0
      ? Math.round((stats.filteredNoise / stats.totalErrors) * 100)
      : 0;

  const anySandboxRunning = (data?.incidents ?? []).some((i) =>
    ["diagnosing", "reproducing", "opening_pr"].includes(i.status)
  );

  const visibleIncidents = (data?.incidents ?? []).filter((inc) => {
    if (feedFilter === "rare") return inc.isRare;
    if (feedFilter === "noise") return !inc.isRare;
    return true;
  });

  async function handleRunAutoFix(incidentId: any) {
    setFixError(null);
    try {
      await triggerAutoFix({ incidentId });
    } catch (err: any) {
      setFixError(err?.message ?? "Failed to start Auto-Fix");
    }
  }

  function speakText(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setVoiceStatus("Speech synthesis is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.04;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }

  function handleVoiceBrief() {
    if (speaking && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const latestRare = (data?.incidents ?? []).find((i: any) => i.isRare);
    const parts = [
      `Night Shift on-call briefing. ${stats.totalErrors} total errors ingested, ${stats.filteredNoise} silenced as noise, ${stats.rareIncidents} rare bugs caught, and ${stats.prsOpened} verified pull requests opened.`,
    ];
    if (latestRare) {
      parts.push(`Latest rare issue: ${latestRare.message}.`);
      if (latestRare.diagnosis) parts.push(`Diagnosis: ${latestRare.diagnosis}`);
      if (latestRare.status === "pr_opened") {
        parts.push("Daytona tests passed and the pull request is open.");
      }
    }
    const summary = parts.join(" ");
    setVoiceStatus(summary);
    speakText(summary);
  }

  function handleVoiceCommand() {
    const SpeechRec =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      setVoiceStatus("Voice commands require Chrome/Edge Web Speech API; use Voice Brief to listen.");
      return;
    }
    const rec = new SpeechRec();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    setVoiceStatus("Listening… try saying 'brief', 'noise', 'fix', or 'clear'.");

    rec.onresult = async (event: any) => {
      const transcript = String(event.results?.[0]?.[0]?.transcript || "").trim();
      const lower = transcript.toLowerCase();
      setVoiceStatus(`Heard: "${transcript}"`);
      if (lower.includes("noise") || lower.includes("burst") || lower.includes("spam")) {
        await triggerNoiseBurst({ count: 10 });
        speakText("Triggered 10 noise repeats. Drain clustering will filter them.");
      } else if (lower.includes("fix") || lower.includes("run")) {
        const target = (data?.incidents ?? []).find(
          (i: any) => i.isRare && i.status === "caught"
        );
        if (target) {
          await handleRunAutoFix(target._id);
          speakText("Starting Daytona verification and auto-fix.");
        } else {
          speakText("No pending rare bug to fix right now.");
        }
      } else if (lower.includes("clear")) {
        await clearAll();
        speakText("Cleared the incident feed.");
      } else {
        handleVoiceBrief();
      }
    };
    rec.onerror = (e: any) => {
      setListening(false);
      setVoiceStatus(`Mic error: ${e?.error || "permission denied"}`);
    };
    rec.onend = () => setListening(false);
    rec.start();
  }

  function speakIncident(inc: any) {
    const parts = [`Incident: ${inc.message}.`];
    if (inc.diagnosis) parts.push(`Mastra diagnosis: ${inc.diagnosis}`);
    if (inc.status === "pr_opened") {
      parts.push("Verified in Daytona sandbox and pull request opened.");
    } else {
      parts.push(`Current status: ${inc.status.replace(/_/g, " ")}.`);
    }
    const text = parts.join(" ");
    setVoiceStatus(text);
    speakText(text);
  }

  async function handleCustomSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!customMessage.trim()) return;
    setBusy(true);
    try {
      await ingestDemoError({
        message: customMessage.trim(),
        stackTrace:
          customStack.trim() ||
          `Error: ${customMessage.trim()}\n  at handler (src/index.js:1:1)`,
        release: "custom@1.0.0",
        environment: "production",
        level: "error",
        ...(customRepo.trim() ? { targetRepoUrl: customRepo.trim() } : {}),
      });
      setCustomMessage("");
      setCustomStack("");
      setCustomRepo("");
      setShowCustom(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shell">
      <nav className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              NS
            </span>
            <div className="brand-copy">
              <span className="brand-name">Night Shift</span>
              <span className="brand-tag">on-call agent</span>
            </div>
          </div>

          <div className="nav-tabs" role="tablist" aria-label="Primary">
            <button
              role="tab"
              aria-selected={page === "dashboard"}
              className={`nav-tab ${page === "dashboard" ? "nav-tab-active" : ""}`}
              onClick={() => setPage("dashboard")}
            >
              Dashboard
            </button>
            <button
              role="tab"
              aria-selected={page === "about"}
              className={`nav-tab ${page === "about" ? "nav-tab-active" : ""}`}
              onClick={() => setPage("about")}
            >
              About
            </button>
          </div>

          <div className="topbar-right">
            <span className="live-watch">
              <span className="blink-dot" />
              Watching 24/7
            </span>
            <span className={`pill ${sentryConfigured ? "pill-ok" : "pill-warn"}`}>
              {sentryConfigured ? "Sentry: On" : "Sentry: Off"}
            </span>
          </div>
        </div>
      </nav>

      {page === "about" ? (
        <main className="container">
          <header className="about-hero">
            <div className="hero-top">
              <span className="eyebrow">Architecture</span>
              <span className="chip-subtle">6-stage autonomous pipeline</span>
            </div>
            <h1>Autonomous incident response, verified before the PR.</h1>
            <p className="subtitle">
              Night Shift sits behind Sentry, filters repeat noise with Drain3,
              and only opens a Pull Request after a real Daytona sandbox
              verifies the fix against tests, build, or syntax checks.
            </p>
          </header>

          <section className="panel">
            <div className="panel-head">
              <h2>End-to-end pipeline</h2>
              <span className="chip-subtle">6 stages</span>
            </div>
            <div className="flow-strip">
              SENTRY → DRAIN-STYLE CLUSTERING → CONVEX → MASTRA → DAYTONA →
              GITCAFE PR &amp; SLACK
            </div>
            <div className="stage-grid">
              {PIPELINE_STAGES.map((s) => (
                <article key={s.step} className="stage-card">
                  <div className="stage-head">
                    <span className="stage-num">{s.step}</span>
                    <h3>{s.name}</h3>
                  </div>
                  <p className="stage-role">{s.role}</p>
                  <p className="stage-detail">{s.detail}</p>
                </article>
              ))}
            </div>
          </section>

          <section className="panel panel-sage">
            <h2>Why Night Shift vs. Sentry Seer?</h2>
            <div className="diff-grid">
              <div className="diff-item">
                <strong>1. Noise-gated first</strong>
                <p>
                  Drain3 clusters recurring errors into one card and drops known
                  noise before spending LLM tokens or paging anyone.
                </p>
              </div>
              <div className="diff-item">
                <strong>2. Sandbox-proven fixes</strong>
                <p>
                  Every patch is verified in an isolated Daytona sandbox before
                  a PR is opened—using <code>npm test</code>,{" "}
                  <code>npm run build</code>, or <code>node --check</code>.
                </p>
              </div>
              <div className="diff-item">
                <strong>3. Built-in self-monitoring</strong>
                <p>
                  Night Shift reports its own frontend errors to Sentry, with
                  real Sentry webhook ingestion wired into Convex.
                </p>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>Use Night Shift on your own product (for your agent)</h2>
              <button
                onClick={handleCopyPrompt}
                className="btn btn-sm btn-primary"
              >
                {copiedPrompt ? "Copied" : "Copy agent prompt"}
              </button>
            </div>
            <p className="muted">
              Paste this into your coding agent (Cursor, Antigravity, Claude
              Code, or Codex) to connect any app to Night Shift:
            </p>
            <pre className="code-block">{agentIntroPrompt}</pre>
          </section>
        </main>
      ) : (
        <main className="container">
          <section className="hero-split">
            <div className="hero-copy">
              <div className="hero-top">
                <span className="eyebrow">3am bug killer</span>
                <button
                  className="eyebrow-link"
                  onClick={() => setPage("about")}
                >
                  Architecture →
                </button>
              </div>
              <h1>Wake up to verified PRs, not 3am pages.</h1>
              <p className="subtitle">
                Drain3 groups repeats into a single quiet issue. Rare bugs get a
                one-click Daytona verification and a clean PR synced to GitCafe.
              </p>

              <div className="hero-actions">
                <button
                  onClick={triggerRareBug}
                  disabled={busy}
                  className="btn btn-primary"
                >
                  {busy ? "Logging…" : "Log new rare bug"}
                </button>
                <button
                  onClick={handleNoiseBurst}
                  disabled={busy}
                  className="btn btn-lime"
                >
                  Spam 10 repeats
                </button>
                <button
                  onClick={triggerRealSentryException}
                  className="btn btn-soft"
                >
                  Send Sentry error
                </button>
                <button
                  onClick={() => setShowCustom((v) => !v)}
                  className="btn btn-soft"
                >
                  {showCustom ? "Close custom" : "Custom repo / bug"}
                </button>
                <button
                  onClick={handleVoiceBrief}
                  className="btn btn-soft"
                >
                  {speaking ? "Stop Voice" : "🔊 Voice Brief"}
                </button>
                <button
                  onClick={handleVoiceCommand}
                  disabled={listening}
                  className="btn btn-soft"
                >
                  {listening ? "Listening…" : "🎙️ Voice Cmd"}
                </button>
                <button onClick={() => clearAll()} className="btn btn-ghost">
                  Clear
                </button>
              </div>
              {voiceStatus && (
                <p className="status-note" role="status">
                  {voiceStatus}
                </p>
              )}
              {showCustom && (
                <form className="custom-form" onSubmit={handleCustomSubmit}>
                  <input
                    type="url"
                    placeholder="Public GitHub repo URL (optional, e.g. https://github.com/owner/repo)"
                    value={customRepo}
                    onChange={(e) => setCustomRepo(e.target.value)}
                  />
                  <input
                    type="text"
                    required
                    placeholder="Error message (e.g. TypeError: Cannot read properties of undefined)"
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                  />
                  <textarea
                    rows={3}
                    placeholder="Stack trace or code snippet (optional)"
                    value={customStack}
                    onChange={(e) => setCustomStack(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn btn-sm btn-primary"
                  >
                    {busy ? "Logging…" : "Log custom rare bug"}
                  </button>
                </form>
              )}
              {sentryStatus && <p className="status-note">{sentryStatus}</p>}
              {fixError && <p className="status-note status-err">{fixError}</p>}
            </div>

            <aside className="kpi-bento" aria-label="Incident metrics">
              <div className="kpi-grid">
                <div className="kpi-cell">
                  <span className="kpi-label">Total errors</span>
                  <strong className="kpi-value">{stats.totalErrors}</strong>
                </div>
                <div className="kpi-cell kpi-cell-muted">
                  <span className="kpi-label">Noise filtered</span>
                  <strong className="kpi-value">{stats.filteredNoise}</strong>
                </div>
                <div className="kpi-cell">
                  <span className="kpi-label">Rare bugs</span>
                  <strong className="kpi-value kpi-forest">
                    {stats.rareIncidents}
                  </strong>
                </div>
                <div className="kpi-cell kpi-cell-lime">
                  <span className="kpi-label">PRs opened</span>
                  <strong className="kpi-value">{stats.prsOpened}</strong>
                </div>
              </div>
              <div className="kpi-meter">
                <div className="kpi-meter-head">
                  <span>Noise reduction</span>
                  <strong>{noiseReductionPct}% suppressed</strong>
                </div>
                <div className="meter-track">
                  <div
                    className="meter-fill"
                    style={{ width: `${noiseReductionPct}%` }}
                  />
                </div>
              </div>
            </aside>
          </section>

          <section className="workspace-grid">
            <div className="panel feed-panel">
              <div className="panel-head feed-head">
                <div className="feed-title-wrap">
                  <h2>Live incident feed</h2>
                  <span className="chip-subtle">
                    {stats.uniqueTemplates} template
                    {stats.uniqueTemplates === 1 ? "" : "s"}
                  </span>
                </div>
                <div className="filter-pills" role="group" aria-label="Filter">
                  {(["all", "rare", "noise"] as const).map((key) => (
                    <button
                      key={key}
                      className={`filter-pill ${feedFilter === key ? "filter-pill-active" : ""}`}
                      onClick={() => setFeedFilter(key)}
                    >
                      {key === "all"
                        ? "All"
                        : key === "rare"
                          ? `Rare (${stats.rareIncidents})`
                          : "Noise"}
                    </button>
                  ))}
                </div>
              </div>

              {data === undefined ? (
                <p className="muted">Connecting to Convex…</p>
              ) : visibleIncidents.length === 0 ? (
                <div className="empty-state">
                  <p className="empty-title">
                    {data.incidents.length === 0
                      ? "No incidents in queue"
                      : "No matching incidents"}
                  </p>
                  <p className="muted">
                    {data.incidents.length === 0
                      ? "Use Log new rare bug or Spam 10 repeats above to watch Drain3 group noise and keep rare issues pinned on top."
                      : "Try switching the filter back to All."}
                  </p>
                </div>
              ) : (
                <ul className="timeline">
                  {visibleIncidents.map((inc) => (
                    <li
                      key={inc._id}
                      className={`incident ${inc.isRare ? "incident-rare" : "incident-noise"}`}
                    >
                      <div className="incident-top">
                        <div className="badges">
                          <span
                            className={`badge ${inc.isRare ? "badge-rare" : "badge-noise"}`}
                          >
                            {inc.isRare
                              ? `Rare · ${inc.status.replace(/_/g, " ")}`
                              : "Noise · ignored"}
                          </span>
                          {inc.mode && (
                            <span className="badge badge-mode">{inc.mode}</span>
                          )}
                          {inc.release && (
                            <span className="badge badge-release">
                              {inc.release}
                            </span>
                          )}
                          {inc.targetRepoUrl && (
                            <span className="badge badge-release">
                              {inc.targetRepoUrl.replace(
                                /^https?:\/\/github\.com\//,
                                ""
                              )}
                            </span>
                          )}
                        </div>
                        <span className="meta">
                          Rarity <strong>{inc.rarityScore.toFixed(2)}</strong> ·{" "}
                          {inc.occurrences}x · {inc.source}
                        </span>
                      </div>

                      <p className="message">{inc.message}</p>
                      <p className="template">
                        Template: <code>{inc.template}</code>
                      </p>

                      {inc.isRare && inc.status !== "pr_opened" && (
                        <div className="card-cta">
                          <button
                            onClick={() => handleRunAutoFix(inc._id)}
                            disabled={anySandboxRunning}
                            className="btn btn-sm btn-primary"
                          >
                            {[
                              "diagnosing",
                              "reproducing",
                              "opening_pr",
                            ].includes(inc.status)
                              ? "Running in Daytona…"
                              : anySandboxRunning
                                ? "Waiting for active sandbox…"
                                : inc.status === "caught"
                                  ? "Auto-fix in Daytona → PR"
                                  : "Retry auto-fix → PR"}
                          </button>
                          <button
                            onClick={() => speakIncident(inc)}
                            className="btn btn-sm btn-soft"
                          >
                            🔊 Listen
                          </button>
                        </div>
                      )}
                      {inc.isRare && inc.status === "pr_opened" && (
                        <div className="card-cta">
                          <button
                            onClick={() => speakIncident(inc)}
                            className="btn btn-sm btn-soft"
                          >
                            🔊 Listen to Brief
                          </button>
                        </div>
                      )}

                      {inc.timeline && inc.timeline.length > 0 && (
                        <ol className="pipeline-steps">
                          {inc.timeline.map((step) => (
                            <li
                              key={step.step}
                              className={`step step-${step.status}`}
                            >
                              <span className="step-dot" />
                              <div>
                                <strong>{step.label}</strong>
                                {step.detail && (
                                  <p className="step-detail">{step.detail}</p>
                                )}
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}

                      {inc.diagnosis && (
                        <div className="artifact artifact-purple">
                          <strong>Mastra diagnosis:</strong> {inc.diagnosis}
                        </div>
                      )}

                      {inc.proposedPatch && (
                        <pre className="stack">{inc.proposedPatch}</pre>
                      )}

                      {inc.testOutput && (
                        <pre className="stack stack-test">{inc.testOutput}</pre>
                      )}

                      {inc.prUrl && (
                        <div className="pr-banner">
                          <span>
                            <strong>PR:</strong> <code>{inc.prUrl}</code>{" "}
                            {inc.prUrl.includes("bombasiro381-cell/winit") && (
                              <a
                                href="https://git.cafe/bombasiro381-cell/winit/pulls"
                                target="_blank"
                                rel="noreferrer"
                                className="slack-tag"
                              >
                                GitCafe Mirror
                              </a>
                            )}
                          </span>
                          {inc.slackPosted && (
                            <span className="slack-tag">Slack notified</span>
                          )}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <aside className="sidebar-stack">
              <section className="panel panel-sage">
                <div className="panel-head">
                  <h2>Sentry webhook</h2>
                  <button
                    onClick={handleCopyWebhook}
                    className="btn btn-sm btn-soft"
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>
                <p className="muted small">
                  Point Sentry Issue Alerts here for zero-touch triage:
                </p>
                <code className="code-block">{webhookUrl}</code>
              </section>

              <section className="panel">
                <div className="panel-head">
                  <h2>Connect your app</h2>
                  <button
                    onClick={handleCopyPrompt}
                    className="btn btn-sm btn-primary"
                  >
                    {copiedPrompt ? "Copied" : "Copy prompt"}
                  </button>
                </div>
                <p className="muted small">
                  Paste into Claude Code, Cursor, Antigravity, or Codex. No new
                  test suite required.
                </p>
                <pre className="code-block code-compact">
                  {agentIntroPrompt}
                </pre>
              </section>
            </aside>
          </section>
        </main>
      )}
    </div>
  );
}
