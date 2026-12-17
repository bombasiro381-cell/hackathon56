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
    const incidents = await ctx.db
      .query("incidents")
      .withIndex("by_createdAt")
      .order("desc")
      .take(50);

    const templates = await ctx.db.query("templates").collect();

    const totalErrors = templates.reduce((sum, t) => sum + t.count, 0);
    const allIncidents = await ctx.db.query("incidents").collect();
    const rareIncidents = allIncidents.filter((i) => i.isRare).length;
    const prsOpened = allIncidents.filter((i) => i.status === "pr_opened").length;
    const filteredNoise = Math.max(0, totalErrors - rareIncidents);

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

async function ingestErrorCore(
  ctx: { db: any; scheduler: any },
  args: {
    message: string;
    stackTrace: string;
    release?: string;
    environment?: string;
    level?: string;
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
  const status = isRare ? "caught" : "ignored_noise";

  const initialTimeline = isRare
    ? [
        {
          step: "caught",
          label: "Caught by Sentry + Drain3",
          status: "done",
          detail: `Rarity ${rarityScore.toFixed(2)} >= ${RARITY_THRESHOLD} (occurrence #${newCount}). Waking Night Shift agent.`,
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

  if (isRare) {
    await ctx.scheduler.runAfter(0, internal.pipeline.runOnCallPipeline, {
      incidentId,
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
    breadcrumbs: v.optional(v.array(breadcrumbValidator)),
  },
  handler: async (ctx, args) => {
    return await ingestErrorCore(ctx, { ...args, source: "sentry_webhook" });
  },
});

export const ingestDemoError = mutation({
  args: {
    message: v.string(),
    stackTrace: v.string(),
    release: v.optional(v.string()),
    environment: v.optional(v.string()),
    level: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await ingestErrorCore(ctx, { ...args, source: "demo" });
  },
});

export const triggerNoiseBurst = mutation({
  args: { count: v.optional(v.number()) },
  handler: async (ctx, { count }) => {
    const total = Math.min(Math.max(count ?? 10, 1), 30);
    const results = [];
    for (let i = 0; i < total; i++) {
      const shard = 10 + ((i * 7) % 80);
      const userId = 1000 + i * 13;
      const res = await ingestErrorCore(ctx, {
        message: `Timeout connecting to shard ${shard} for user ${userId}`,
        stackTrace: `TimeoutError: Timeout connecting to shard ${shard}\n  at Pool.connect (src/db/pool.ts:84)\n  at getUserProfile (src/services/user.ts:29)`,
        release: "night-shift-demo@1.0.2",
        environment: "production",
        level: "warning",
        source: "demo",
      });
      results.push(res);
    }
    return { sent: total, lastRarity: results[results.length - 1]?.rarityScore };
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
