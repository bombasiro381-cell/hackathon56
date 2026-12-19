import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from "./_generated/server";
import { internal } from "./_generated/api";
import {
  RARITY_THRESHOLD,
  computeRarityScore,
  matchCluster,
  tokenizeAndMask,
} from "./drain3";

const breadcrumbValidator = v.object({
  category: v.optional(v.string()),
  message: v.optional(v.string()),
  timestamp: v.optional(v.number()),
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const rawIncidents = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(50);

    const incidents = [...rawIncidents].sort((a, b) => {
      if (a.isRare !== b.isRare) return a.isRare ? -1 : 1;
      if (b.rarityScore !== a.rarityScore) return b.rarityScore - a.rarityScore;
      return b.createdAt - a.createdAt;
    });

    const templates = await ctx.db.query("templates").collect();

    const totalErrors = templates.reduce((sum, t) => sum + t.count, 0);
    const allIncidents = await ctx.db.query("incidents").collect();
    const rareIncidents = allIncidents.filter((i) => i.isRare).length;
    const prsOpened = allIncidents.filter((i) => i.status === "pr_opened").length;
    const filteredNoise = templates.reduce(
      (sum, t) => sum + Math.max(0, t.count - 1),
      0
    );

    return {
      incidents,
      stats: {
        totalErrors,
        filteredNoise,
        rareIncidents,
        prsOpened,
        uniqueTemplates: templates.length,
      },
    };
  },
});

export const getById = internalQuery({
  args: { incidentId: v.id("incidents") },
  handler: async (ctx, { incidentId }) => {
    return await ctx.db.get(incidentId);
  },
});

export const getNextQueued = internalQuery({
  args: {},
  handler: async (ctx) => {
    const recent = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt")
      .order("asc")
      .take(50);
    return recent.find((i) => i.status === "queued") ?? null;
  },
});

async function ingestErrorCore(
  ctx: { db: any; scheduler: any },
  args: {
    message: string;
    stackTrace: string;
    release?: string;
    environment?: string;
    level?: string;
    targetRepoUrl?: string;
    sentryUrl?: string;
    source: string;
    breadcrumbs?: Array<{
      category?: string;
      message?: string;
      timestamp?: number;
    }>;
  }
) {
  const now = Date.now();
  const tokens = tokenizeAndMask(args.message);
  const sameLengthClusters = await ctx.db
    .query("templates")
    .withIndex("by_tokenCount", (q: any) => q.eq("tokenCount", tokens.length))
    .collect();

  const matched = matchCluster(tokens, sameLengthClusters);

  let templateId;
  let templateString: string;
  let newCount: number;

  if (matched) {
    newCount = matched.cluster.count + 1;
    templateString = matched.mergedTokens.join(" ");
    templateId = matched.cluster._id;
    await ctx.db.patch(templateId, {
      tokens: matched.mergedTokens,
      template: templateString,
      count: newCount,
      lastSeenAt: now,
    });
  } else {
    newCount = 1;
    templateString = tokens.join(" ");
    templateId = await ctx.db.insert("templates", {
      template: templateString,
      tokens,
      tokenCount: tokens.length,
      count: newCount,
      lastSeenAt: now,
    });
  }

  const rarityScore = computeRarityScore(newCount);
  const isRare = rarityScore >= RARITY_THRESHOLD;

  const existingIncident = await ctx.db
    .query("incidents")
    .withIndex("by_templateId", (q: any) => q.eq("templateId", templateId))
    .first();

  if (existingIncident) {
    const keepStatus = [
      "diagnosing",
      "reproducing",
      "opening_pr",
      "pr_opened",
      "tests_passed",
    ].includes(existingIncident.status);
    const nextStatus = keepStatus
      ? existingIncident.status
      : isRare
        ? existingIncident.status
        : "ignored_noise";

    await ctx.db.patch(existingIncident._id, {
      fingerprint: templateString,
      template: templateString,
      message: args.message,
      rarityScore,
      isRare: keepStatus ? existingIncident.isRare : isRare,
      occurrences: newCount,
      status: nextStatus,
      lastSeenAt: now,
    });

    return {
      incidentId: existingIncident._id,
      template: templateString,
      rarityScore,
      isRare: keepStatus ? existingIncident.isRare : isRare,
      occurrences: newCount,
      status: nextStatus,
    };
  }

  const status = isRare ? "caught" : "ignored_noise";

  const initialTimeline = isRare
    ? [
        {
          step: "caught",
          label: "Caught by Sentry + Drain3",
          status: "done",
          detail: `Rarity ${rarityScore.toFixed(2)} >= ${RARITY_THRESHOLD} (occurrence #${newCount}). Ready for Auto-Fix.`,
          timestamp: now,
        },
      ]
    : undefined;

  const incidentId = await ctx.db.insert("incidents", {
    fingerprint: templateString,
    templateId,
    template: templateString,
    message: args.message,
    stackTrace: args.stackTrace,
    release: args.release,
    environment: args.environment,
    level: args.level ?? "error",
    targetRepoUrl: args.targetRepoUrl,
    sentryUrl: args.sentryUrl,
    rarityScore,
    isRare,
    occurrences: newCount,
    status,
    source: args.source,
    breadcrumbs: args.breadcrumbs,
    timeline: initialTimeline,
    createdAt: now,
    lastSeenAt: now,
  });

  if (isRare && args.source === "sentry_webhook") {
    const tenMinAgo = now - 10 * 60 * 1000;
    const recent = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(25);
    const hasRecentLive = recent.some(
      (i: any) => i.mode === "live" && i.lastSeenAt > tenMinAgo
    );
    await ctx.scheduler.runAfter(0, internal.pipeline.runOnCallPipeline, {
      incidentId,
      forceReplay: hasRecentLive,
    });
  }

  return {
    incidentId,
    template: templateString,
    rarityScore,
    isRare,
    occurrences: newCount,
    status,
  };
}

export const recordPipelineStep = internalMutation({
  args: {
    incidentId: v.id("incidents"),
    status: v.string(),
    step: v.string(),
    label: v.string(),
    stepStatus: v.string(),
    detail: v.optional(v.string()),
    diagnosis: v.optional(v.string()),
    memoryMatch: v.optional(v.string()),
    docsContext: v.optional(v.string()),
    proposedPatch: v.optional(v.string()),
    testOutput: v.optional(v.string()),
    prUrl: v.optional(v.string()),
    slackPosted: v.optional(v.boolean()),
    mode: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const incident = await ctx.db.get(args.incidentId);
    if (!incident) return;

    const now = Date.now();
    const existing = incident.timeline ?? [];
    const idx = existing.findIndex((t) => t.step === args.step);
    const entry = {
      step: args.step,
      label: args.label,
      status: args.stepStatus,
      detail: args.detail,
      timestamp: now,
    };

    const nextTimeline =
      idx >= 0
        ? existing.map((t, i) => (i === idx ? entry : t))
        : [...existing, entry];

    await ctx.db.patch(args.incidentId, {
      status: args.status,
      timeline: nextTimeline,
      lastSeenAt: now,
      ...(args.diagnosis !== undefined ? { diagnosis: args.diagnosis } : {}),
      ...(args.memoryMatch !== undefined
        ? { memoryMatch: args.memoryMatch }
        : {}),
      ...(args.docsContext !== undefined
        ? { docsContext: args.docsContext }
        : {}),
      ...(args.proposedPatch !== undefined
        ? { proposedPatch: args.proposedPatch }
        : {}),
      ...(args.testOutput !== undefined ? { testOutput: args.testOutput } : {}),
      ...(args.prUrl !== undefined ? { prUrl: args.prUrl } : {}),
      ...(args.slackPosted !== undefined
        ? { slackPosted: args.slackPosted }
        : {}),
      ...(args.mode !== undefined ? { mode: args.mode } : {}),
    });
  },
});

export const ingestFromWebhook = internalMutation({
  args: {
    message: v.string(),
    stackTrace: v.string(),
    release: v.optional(v.string()),
    environment: v.optional(v.string()),
    level: v.optional(v.string()),
    sentryUrl: v.optional(v.string()),
    breadcrumbs: v.optional(v.array(breadcrumbValidator)),
  },
  handler: async (ctx, args) => {
    return await ingestErrorCore(ctx, { ...args, source: "sentry_webhook" });
  },
});

export const getStats = internalQuery({
  args: {},
  handler: async (ctx) => {
    const templates = await ctx.db.query("templates").collect();
    const totalErrors = templates.reduce((sum, t) => sum + t.count, 0);
    const filteredNoise = templates.reduce(
      (sum, t) => sum + Math.max(0, t.count - 1),
      0
    );
    return { totalErrors, filteredNoise };
  },
});

export const ingestDemoError = mutation({
  args: {
    message: v.string(),
    stackTrace: v.string(),
    release: v.optional(v.string()),
    environment: v.optional(v.string()),
    level: v.optional(v.string()),
    targetRepoUrl: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ingestErrorCore(ctx, { ...args, source: "demo" });
  },
});

export const triggerNoiseBurst = mutation({
  args: { count: v.optional(v.number()) },
  handler: async (ctx, { count }) => {
    const total = Math.min(Math.max(count ?? 10, 1), 50);
    const results = [];
    for (let i = 0; i < total; i++) {
      const region = 10 + ((i * 7) % 80);
      const reqId = 1000 + i * 13;
      const res = await ingestErrorCore(ctx, {
        message: `Cache miss fallback: cold key prefs_${reqId} served from origin (edge ${region})`,
        stackTrace: `Info: Cache miss fallback for key prefs_${reqId}\n  at readEdgeCache (src/cache/store.ts:42)\n  at loadPreferences (src/services/prefs.ts:19)`,
        release: "night-shift-demo@1.0.2",
        environment: "production",
        level: "info",
        source: "demo",
      });
      results.push(res);
    }
    return { sent: total, lastRarity: results[results.length - 1]?.rarityScore };
  },
});

export const triggerAutoFix = mutation({
  args: { incidentId: v.id("incidents") },
  handler: async (ctx, { incidentId }) => {
    const incident = await ctx.db.get(incidentId);
    if (!incident) throw new Error("Incident not found");

    const activeStatuses = new Set(["diagnosing", "reproducing", "opening_pr"]);
    const recent = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(25);
    const busy = recent.find((i: any) => activeStatuses.has(i.status));
    if (busy) {
      throw new Error("Another Daytona sandbox is currently running. Wait for it to finish.");
    }

    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    const hasRecentLive = recent.some(
      (i: any) => i.mode === "live" && i.lastSeenAt > tenMinAgo
    );

    await ctx.db.patch(incidentId, {
      status: "diagnosing",
      lastSeenAt: Date.now(),
    });
    await ctx.scheduler.runAfter(0, internal.pipeline.runOnCallPipeline, {
      incidentId,
      forceReplay: hasRecentLive,
    });
    return { ok: true };
  },
});

export const clearAll = mutation({
  args: {},
  handler: async (ctx) => {
    const incidents = await ctx.db.query("incidents").collect();
    for (const inc of incidents) {
      await ctx.db.delete(inc._id);
    }
    const templates = await ctx.db.query("templates").collect();
    for (const tpl of templates) {
      await ctx.db.delete(tpl._id);
    }
  },
});
