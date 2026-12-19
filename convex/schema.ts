import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  templates: defineTable({
    template: v.string(),
    tokens: v.array(v.string()),
    tokenCount: v.number(),
    count: v.number(),
    lastSeenAt: v.number(),
  }).index("by_tokenCount", ["tokenCount"]),

  incidents: defineTable({
    fingerprint: v.string(),
    templateId: v.id("templates"),
    template: v.string(),
    message: v.string(),
    stackTrace: v.string(),
    release: v.optional(v.string()),
    environment: v.optional(v.string()),
    level: v.string(),
    targetRepoUrl: v.optional(v.string()),
    rarityScore: v.number(),
    isRare: v.boolean(),
    occurrences: v.number(),
    status: v.string(),
    source: v.string(),
    breadcrumbs: v.optional(
      v.array(
        v.object({
          category: v.optional(v.string()),
          message: v.optional(v.string()),
          timestamp: v.optional(v.number()),
        })
      )
    ),
    timeline: v.optional(
      v.array(
        v.object({
          step: v.string(),
          label: v.string(),
          status: v.string(),
          detail: v.optional(v.string()),
          timestamp: v.number(),
        })
      )
    ),
    diagnosis: v.optional(v.string()),
    memoryMatch: v.optional(v.string()),
    docsContext: v.optional(v.string()),
    proposedPatch: v.optional(v.string()),
    testOutput: v.optional(v.string()),
    prUrl: v.optional(v.string()),
    sentryUrl: v.optional(v.string()),
    slackPosted: v.optional(v.boolean()),
    mode: v.optional(v.string()),
    createdAt: v.number(),
    lastSeenAt: v.number(),
  })
    .index("by_createdAt", ["createdAt"])
    .index("by_templateId", ["templateId"]),
});
