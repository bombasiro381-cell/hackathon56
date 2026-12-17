import { useState } from "react";
import * as Sentry from "@sentry/react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

function getWebhookUrl(): string {
  const convexUrl = (import.meta.env.VITE_CONVEX_URL as string | undefined) ?? "";
  if (!convexUrl) return "https://<your-deployment>.convex.site/sentry-webhook";
  return `${convexUrl.replace(".convex.cloud", ".convex.site")}/sentry-webhook`;
}

export default function App() {
  const data = useQuery(api.incidents.list);
  const ingestDemoError = useMutation(api.incidents.ingestDemoError);
  const triggerNoiseBurst = useMutation(api.incidents.triggerNoiseBurst);
  const clearAll = useMutation(api.incidents.clearAll);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sentryStatus, setSentryStatus] = useState<string | null>(null);

  const sentryConfigured = Boolean(import.meta.env.VITE_SENTRY_DSN);
  const webhookUrl = getWebhookUrl();

  async function handleCopyWebhook() {
    await navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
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
        release: "night-shift-demo@1.0.3",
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

  return (
    <div className="shell">
      <nav className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              NS
            </span>
            <div className="brand-copy">
              <span className="brand-name">NIGHT SHIFT</span>
              <span className="brand-tag">AUTONOMOUS ON-CALL</span>
            </div>
          </div>

          <div className="topbar-right">
            <span className="live-watch">
              <span className="blink-sq" />
              WATCHING 24/7
            </span>
            <span className={`pill ${sentryConfigured ? "pill-ok" : "pill-warn"}`}>
              {sentryConfigured ? "SENTRY SDK: ON" : "SENTRY DSN: OFF"}
            </span>
          </div>
        </div>
      </nav>

      <main className="container">
        <header className="hero-box">
          <div className="hero-top">
            <span className="stamp">3AM BUG KILLER</span>
            <span className="chain-tag">
              SENTRY → DRAIN3 → CONVEX → SUPERMEMORY + FIRECRAWL → MASTRA →
              DAYTONA → COMPOSIO
            </span>
          </div>
          <h1>WAKE UP TO VERIFIED PRS, NOT 3AM PAGES.</h1>
          <p className="subtitle">
            Drain3 drops noisy repeats. Rare crashes wake Mastra, get tested in
            a real Daytona sandbox, and ship as verified PRs.
          </p>
        </header>

        <section className="stats-grid">
          <div className="stat-card card-cream">
            <span className="stat-label">TOTAL ERRORS</span>
            <strong className="stat-value">{stats.totalErrors}</strong>
          </div>
          <div className="stat-card card-yellow">
            <span className="stat-label">NOISE FILTERED (0 PAGES)</span>
            <strong className="stat-value">{stats.filteredNoise}</strong>
          </div>
          <div className="stat-card card-coral">
            <span className="stat-label">RARE BUGS CAUGHT</span>
            <strong className="stat-value">{stats.rareIncidents}</strong>
          </div>
          <div className="stat-card card-lime">
            <span className="stat-label">VERIFIED PRS OPENED</span>
            <strong className="stat-value">{stats.prsOpened}</strong>
          </div>
        </section>

        <section className="controls-grid">
          <div className="panel panel-cyan">
            <div className="panel-head">
              <h2>SENTRY WEBHOOK</h2>
              <button onClick={handleCopyWebhook} className="btn btn-sm">
                {copied ? "COPIED!" : "COPY URL"}
              </button>
            </div>
            <p className="muted">
              Point Sentry Issue Alerts here for zero-touch triage:
            </p>
            <code className="code-block">{webhookUrl}</code>
          </div>

          <div className="panel panel-white">
            <h2>DEMO &amp; TEST TRIGGERS</h2>
            <div className="actions">
              <button
                onClick={triggerRareBug}
                disabled={busy}
                className="btn btn-primary"
              >
                {busy ? "RUNNING..." : "TRIGGER RARE BUG (AUTO-FIX)"}
              </button>
              <button
                onClick={handleNoiseBurst}
                disabled={busy}
                className="btn btn-yellow"
              >
                SPAM 10 KNOWN ERRORS (0 PAGES)
              </button>
              <button
                onClick={triggerRealSentryException}
                className="btn btn-purple"
              >
                SEND REAL SENTRY ERROR
              </button>
              <button onClick={() => clearAll()} className="btn btn-ghost">
                CLEAR
              </button>
            </div>
            {sentryStatus && <p className="status-note">{sentryStatus}</p>}
          </div>
        </section>

        <section className="panel panel-white">
          <div className="panel-head">
            <h2>LIVE INCIDENT FEED</h2>
            <span className="template-count">
              {stats.uniqueTemplates} DRAIN3 TEMPLATE
              {stats.uniqueTemplates === 1 ? "" : "S"}
            </span>
          </div>

          {data === undefined ? (
            <p className="muted">Connecting to Convex…</p>
          ) : data.incidents.length === 0 ? (
            <div className="empty-state">
              <p className="empty-title">NO INCIDENTS IN QUEUE</p>
              <p className="muted">
                Hit <strong>TRIGGER RARE BUG (AUTO-FIX)</strong> or{" "}
                <strong>SPAM 10 KNOWN ERRORS</strong> above to watch Night Shift
                in action.
              </p>
            </div>
          ) : (
            <ul className="timeline">
              {data.incidents.map((inc) => (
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
                          ? `RARE · ${inc.status.toUpperCase()}`
                          : "NOISE · IGNORED"}
                      </span>
                      {inc.mode && (
                        <span className="badge badge-mode">{inc.mode}</span>
                      )}
                      {inc.release && (
                        <span className="badge badge-release">
                          {inc.release}
                        </span>
                      )}
                    </div>
                    <span className="meta">
                      RARITY <strong>{inc.rarityScore.toFixed(2)}</strong> ·{" "}
                      {inc.occurrences}X · {inc.source.toUpperCase()}
                    </span>
                  </div>

                  <p className="message">{inc.message}</p>
                  <p className="template">
                    TEMPLATE: <code>{inc.template}</code>
                  </p>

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

                  {inc.memoryMatch && (
                    <div className="artifact artifact-yellow">
                      <strong>SUPERMEMORY RECALL:</strong> {inc.memoryMatch}
                    </div>
                  )}

                  {inc.docsContext && (
                    <div className="artifact artifact-cyan">
                      <strong>FIRECRAWL DOCS:</strong> {inc.docsContext}
                    </div>
                  )}

                  {inc.diagnosis && (
                    <div className="artifact artifact-purple">
                      <strong>MASTRA DIAGNOSIS:</strong> {inc.diagnosis}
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
                        <strong>PR:</strong> <code>{inc.prUrl}</code>
                      </span>
                      {inc.slackPosted && (
                        <span className="slack-tag">SLACK NOTIFIED</span>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
