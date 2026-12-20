"use node";

import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

const RECORDED_DEC19_RUN = {
  diagnosis:
    "Recorded real run, Dec 19: applyPromo is invoked with an undefined or malformed promo object, so accessing promo.discountCents throws a TypeError. Adding a guard that validates the promo argument before reading its properties prevents the crash.",
  patch: [
    "--- a/src/billing/checkout.js",
    "+++ b/src/billing/checkout.js",
    "@@ -1,3 +1,7 @@",
    " export function applyPromo(order, promo) {",
    "+  // Guard against undefined or null promo objects",
    "+  if (!promo) {",
    "+    return order.totalCents;",
    "+  }",
    "   return order.totalCents - promo.discountCents;",
    " }",
  ].join("\n"),
  testOutput: [
    "Recorded real run, Dec 19 (winit#11 · Daytona 3.4s · alert to PR 8.2s)",
    "Verification mode: test",
    "",
    "Before patch (exit 1): > node --test -> ✖ applyPromo handles missing promo (pass 0, fail 1)",
    "git apply (exit 0)",
    "After patch (exit 0): > node --test -> ✔ applyPromo handles missing promo (pass 1, fail 0)",
  ].join("\n"),
  beforeFail: 1,
  afterPass: 1,
  daytonaSeconds: "3.4",
  prUrl: "https://github.com/bombasiro381-cell/winit/pull/11",
};

async function runMastraDiagnosis(incident: {
  message: string;
  stackTrace: string;
  release?: string;
  environment?: string;
}): Promise<{ diagnosis: string; patch: string; live: boolean }> {
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);

  if (!hasGroq && !hasOpenAi) {
    // Fail closed: never present the recorded diagnosis as a live one.
    throw new Error("No GROQ_API_KEY / OPENAI_API_KEY configured for Mastra");
  }

  const { Agent } = await import("@mastra/core/agent");
  const model = hasGroq
    ? "groq/openai/gpt-oss-120b"
    : "openai/gpt-4o-mini";

  const agent = new Agent({
    id: "night-shift-debugger",
    name: "Night Shift On-Call Engineer",
    instructions:
      "You are Night Shift, an autonomous on-call engineer. Given a Sentry error message, stack trace, and release, return JSON with keys `diagnosis` (2 concise sentences) and `patch` (a standard `git apply` unified diff starting with `--- a/` and `+++ b/` and valid `@@` hunk headers; never use `*** Begin Patch`).",
    model,
  });

  const prompt = [
    `Error: ${incident.message}`,
    `Release: ${incident.release ?? "unknown"}`,
    `Environment: ${incident.environment ?? "production"}`,
    `Stack trace:\n${incident.stackTrace}`,
    'Respond ONLY with valid JSON: {"diagnosis": "...", "patch": "..."}',
  ].join("\n\n");

  const result = await agent.generate(prompt);
  try {
    const cleaned = result.text
      .replace(/^```json\s*/i, "")
      .replace(/```$/i, "")
      .trim();
    const parsed = JSON.parse(cleaned);
    return {
      live: true,
      diagnosis: String(parsed.diagnosis || result.text),
      patch: String(parsed.patch || "// No diff returned"),
    };
  } catch {
    return {
      live: true,
      diagnosis: result.text.slice(0, 400),
      patch: "// Agent returned prose diagnosis; manual patch review needed",
    };
  }
}

function normalizeUnifiedDiff(rawPatch: string): string {
  const trimmed = rawPatch.trim();
  if (!trimmed.includes("*** Begin Patch")) {
    return trimmed.replace(/^@@\s*$/gm, "@@ -1,1 +1,1 @@") + "\n";
  }

  const lines = trimmed.split("\n");
  const out: string[] = [];
  for (const line of lines) {
    if (line.startsWith("*** Begin Patch") || line.startsWith("*** End Patch")) {
      continue;
    }
    const updateMatch = line.match(/^\*\*\* Update File:\s*(.+)$/);
    if (updateMatch) {
      const filePath = updateMatch[1].trim();
      out.push(`--- a/${filePath}`);
      out.push(`+++ b/${filePath}`);
      continue;
    }
    if (line.trim() === "@@") {
      out.push("@@ -1,1 +1,1 @@");
      continue;
    }
    out.push(line);
  }
  return out.join("\n") + "\n";
}

async function runDaytonaVerification(
  patch: string,
  targetRepoUrlOverride?: string,
  retryWithMastra?: (
    applyError: string,
    fileContent: string,
    filePath: string
  ) => Promise<string | null>
): Promise<{
  passed: boolean;
  verified: boolean;
  verifyMode: string;
  output: string;
  live: boolean;
  reproduced: boolean;
  beforeFail?: number;
  afterPass?: number;
  appliedDiff?: string;
  patchedFiles: Array<{ path: string; content: string }>;
}> {
  const apiKey = process.env.DAYTONA_API_KEY;
  const repoUrl = targetRepoUrlOverride || process.env.TARGET_REPO_URL;
  const normalizedPatch = normalizeUnifiedDiff(patch);

  if (!apiKey || !repoUrl) {
    // Fail closed: a missing Daytona key / target repo must never look verified.
    return {
      live: false,
      passed: false,
      verified: false,
      reproduced: false,
      verifyMode: "unconfigured",
      output:
        "Daytona is not configured (DAYTONA_API_KEY / TARGET_REPO_URL missing) - nothing was verified; PR blocked.",
      patchedFiles: [],
    };
  }

  const { Daytona } = await import("@daytonaio/sdk");
  const daytona = new Daytona({ apiKey });
  const sandbox = await daytona.create({ language: "typescript" });
  try {
    await sandbox.git.clone(repoUrl, "workspace");

    const detectRes = await sandbox.process.executeCommand(
      `cd workspace && node -e 'const fs=require("fs"); if(!fs.existsSync("package.json")){console.log("syntax");process.exit(0);} const p=JSON.parse(fs.readFileSync("package.json","utf8")); const s=p.scripts||{}; if(s.test && !s.test.includes("no test specified")){console.log("test");} else if(s.build){console.log("build");} else {console.log("syntax");}'`
    );
    const verifyMode =
      detectRes.result.trim().split("\n").pop()?.trim() || "test";
    const installPrefix =
      "(if [ -f package.json ] && [ ! -d node_modules ] && grep -q '\"devDependencies\"' package.json; then npm install --no-audit --no-fund --silent; fi) && ";

    const preCmd =
      verifyMode === "test"
        ? `cd workspace && ${installPrefix}npm test`
        : verifyMode === "build"
          ? `cd workspace && ${installPrefix}npm run build`
          : `cd workspace && echo "No test/build script found — will verify patched files with node --check"`;

    const pre = await sandbox.process.executeCommand(preCmd);
    await sandbox.fs.uploadFile(
      Buffer.from(normalizedPatch, "utf8"),
      "workspace/fix.patch"
    );
    let applyRes = await sandbox.process.executeCommand(
      "cd workspace && git apply --recount --ignore-whitespace fix.patch"
    );

    if (applyRes.exitCode !== 0 && retryWithMastra) {
      const targetMatch = normalizedPatch.match(/^\+\+\+\s+b\/(.+)$/m);
      const targetPath = targetMatch?.[1]?.trim() || "src/billing/checkout.js";
      let fileContent = "";
      try {
        const buf = await sandbox.fs.downloadFile(`workspace/${targetPath}`);
        fileContent = buf.toString("utf8");
      } catch {
        fileContent = "";
      }
      const corrected = await retryWithMastra(
        applyRes.result,
        fileContent,
        targetPath
      );
      if (corrected) {
        const retryPatch = normalizeUnifiedDiff(corrected);
        await sandbox.fs.uploadFile(
          Buffer.from(retryPatch, "utf8"),
          "workspace/fix.patch"
        );
        applyRes = await sandbox.process.executeCommand(
          "cd workspace && git apply --recount --ignore-whitespace fix.patch"
        );
      }
    }

    const namesRes = await sandbox.process.executeCommand(
      "cd workspace && git diff --name-only"
    );
    const diffRes = await sandbox.process.executeCommand(
      "cd workspace && git diff"
    );
    const appliedDiff = diffRes.result?.trim() || undefined;
    const changedPaths = namesRes.result
      .split("\n")
      .map((s: string) => s.trim())
      .filter(Boolean);

    // Paths come from an LLM-written patch and end up in a shell command.
    const SAFE_PATH = /^[A-Za-z0-9_./@-]+$/;
    const unsafePaths = changedPaths.filter((p: string) => !SAFE_PATH.test(p));
    const jsFiles = changedPaths.filter(
      (p: string) => SAFE_PATH.test(p) && /\.(m|c)?js$/.test(p)
    );
    const postCmd =
      verifyMode === "test"
        ? `cd workspace && ${installPrefix}npm test`
        : verifyMode === "build"
          ? `cd workspace && ${installPrefix}npm run build`
          : jsFiles.length > 0
            ? `cd workspace && ${jsFiles.map((f: string) => `node --check "${f}"`).join(" && ")}`
            : `cd workspace && echo "Patch applied cleanly (no JS files to syntax-check)"`;

    const post = await sandbox.process.executeCommand(postCmd);
    // The bug must reproduce: the suite has to FAIL before the patch (test/build
    // modes) and PASS after it. A suite that already passed proves nothing.
    const reproduced = verifyMode === "syntax" || pre.exitCode !== 0;
    const passed =
      applyRes.exitCode === 0 &&
      post.exitCode === 0 &&
      reproduced &&
      unsafePaths.length === 0;
    const verified = passed && verifyMode !== "syntax";
    const countOf = (text: string, kind: "fail" | "pass") => {
      const m = text.match(new RegExp(`(?:ℹ|#)\\s*${kind}\\s+(\\d+)`));
      return m ? Number(m[1]) : undefined;
    };

    const patchedFiles: Array<{ path: string; content: string }> = [];
    if (passed) {
      for (const filePath of changedPaths.slice(0, 5)) {
        const buf = await sandbox.fs.downloadFile(`workspace/${filePath}`);
        patchedFiles.push({ path: filePath, content: buf.toString("utf8") });
      }
    }

    return {
      live: true,
      passed,
      verified,
      verifyMode,
      reproduced,
      beforeFail: countOf(pre.result, "fail"),
      afterPass: countOf(post.result, "pass"),
      output: `${!reproduced ? "NOT REPRODUCED: the suite already passed before the patch, so this fix is unproven.\n" : ""}${unsafePaths.length > 0 ? "BLOCKED: patch touches paths with unsafe characters.\n" : ""}Sandbox ID: ${sandbox.id ?? "unknown"}\nVerification mode: ${verifyMode}${verifyMode === "syntax" ? " (unverified — no test/build suite)" : ""}\n\nBefore patch (exit ${pre.exitCode}):\n${pre.result.slice(0, 300)}\n\ngit apply (exit ${applyRes.exitCode}): ${applyRes.result.slice(0, 200)}\n\nAfter patch (exit ${post.exitCode}):\n${post.result.slice(0, 500)}`,
      appliedDiff,
      patchedFiles,
    };
  } finally {
    sandbox.delete().catch((err: unknown) => {
      console.error("Failed to delete Daytona sandbox:", err);
    });
  }
}

async function openPrAndNotifySlack(params: {
  incidentId: string;
  message: string;
  diagnosis: string;
  patch: string;
  patchedFiles: Array<{ path: string; content: string }>;
  targetRepoUrl?: string;
  sentryUrl?: string;
  noiseSilenced?: number;
  verifiedLine?: string;
}): Promise<{ prUrl: string; slackPosted: boolean; live: boolean }> {
  const githubToken = process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;

  const isCustomExternalRepo =
    Boolean(params.targetRepoUrl) &&
    (!repo ||
      !params.targetRepoUrl!.toLowerCase().includes(repo.toLowerCase()));

  if (isCustomExternalRepo) {
    let slackPosted = false;
    if (slackWebhookUrl) {
      const slackRes = await fetch(slackWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `🚨 *Night Shift* verified a fix in Daytona for custom repo ${params.targetRepoUrl}:\n• *Error:* ${params.message}\n• *Diagnosis:* ${params.diagnosis}`,
        }),
      });
      slackPosted = slackRes.ok;
    }
    return {
      live: true,
      prUrl: `${params.targetRepoUrl} (verified patch ready — PR skipped for external repo)`,
      slackPosted,
    };
  }

  if (!githubToken || !repo) {
    throw new Error("GITHUB_TOKEN / GITHUB_REPO not configured - PR not opened");
  }

  const [owner, repoName] = repo.split("/");
  const branch = `night-shift/${params.incidentId.slice(-6)}`;
  const headers = {
    Authorization: `Bearer ${githubToken}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
    "User-Agent": "night-shift-oncall",
  };

  const repoRes = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}`,
    { headers }
  );
  const repoData: any = repoRes.ok ? await repoRes.json() : {};
  const baseBranch = repoData?.default_branch || "main";

  const refRes = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/git/ref/heads/${baseBranch}`,
    { headers }
  );
  if (!refRes.ok) {
    throw new Error(
      `GitHub ref lookup failed: ${refRes.status} ${await refRes.text()}`
    );
  }
  const refData: any = await refRes.json();
  const baseSha = refData.object.sha;

  const createBranchRes = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/git/refs`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
    }
  );
  if (!createBranchRes.ok && createBranchRes.status !== 422) {
    throw new Error(
      `GitHub branch create failed: ${createBranchRes.status} ${await createBranchRes.text()}`
    );
  }

  if (params.patchedFiles.length === 0) {
    throw new Error("No verified patched files to commit - refusing to open PR");
  }
  const filesToCommit = params.patchedFiles;

  for (const file of filesToCommit) {
    const fileRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}/contents/${file.path}?ref=${branch}`,
      { headers }
    );
    const fileData: any = fileRes.ok ? await fileRes.json() : null;

    const putRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}/contents/${file.path}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          message: `fix(night-shift): ${params.message.slice(0, 60)}`,
          content: Buffer.from(file.content, "utf8").toString("base64"),
          branch,
          ...(fileData?.sha ? { sha: fileData.sha } : {}),
        }),
      }
    );
    if (!putRes.ok) {
      throw new Error(
        `GitHub commit failed (${file.path}): ${putRes.status} ${await putRes.text()}`
      );
    }
  }

  const prRes = await fetch(
    `https://api.github.com/repos/${owner}/${repoName}/pulls`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: `fix(night-shift): ${params.message.slice(0, 60)}`,
        head: branch,
        base: baseBranch,
        body: `## Night Shift Autonomous Fix\n\n**Diagnosis:** ${params.diagnosis}\n\n**Daytona Sandbox:** ${params.verifiedLine ?? "suite failed before the patch and passed after it"}.\n\n\`\`\`diff\n${params.patch}\n\`\`\``,
      }),
    }
  );
  if (!prRes.ok) {
    throw new Error(
      `GitHub PR create failed: ${prRes.status} ${await prRes.text()}`
    );
  }
  const prData: any = await prRes.json();
  const prUrl = prData.html_url;
  const gitCafeRepoUrl =
    process.env.GITCAFE_REPO_URL ||
    `https://git.cafe/${owner}/${repoName}`;
  const gitCafePullsUrl = `${gitCafeRepoUrl}/pulls`;
  let gitCafeReachable = false;
  try {
    const gcRes = await fetch(gitCafeRepoUrl, { method: "HEAD" });
    gitCafeReachable = gcRes.ok;
  } catch {
    gitCafeReachable = false;
  }

  let slackPosted = false;
  if (slackWebhookUrl) {
    const lines = [
      "🚨 *Night Shift* caught a rare error, verified the fix in Daytona, and opened a PR:",
      `• *Error:* ${params.message}`,
      `• *Diagnosis:* ${params.diagnosis}`,
      ...(params.verifiedLine ? [`• *Verified:* ${params.verifiedLine}`] : []),
      ...(typeof params.noiseSilenced === "number"
        ? [`• *Noise:* ${params.noiseSilenced} similar errors silenced today`]
        : []),
      ...(params.sentryUrl ? [`• *Sentry:* ${params.sentryUrl}`] : []),
      `• *PR:* ${prUrl}`,
      ...(gitCafeReachable ? [`• *GitCafe:* ${gitCafePullsUrl}`] : []),
    ];
    const slackRes = await fetch(slackWebhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "Night Shift",
        text: lines.join("\n"),
      }),
    });
    slackPosted = slackRes.ok;
  }

  return { live: true, prUrl, slackPosted };
}

export const runOnCallPipeline = internalAction({
  args: {
    incidentId: v.id("incidents"),
    forceReplay: v.optional(v.boolean()),
  },
  handler: async (ctx, { incidentId, forceReplay }) => {
    const incident = await ctx.runQuery(internal.incidents.getById, {
      incidentId,
    });
    if (!incident) return;

    try {
      // 1. Mastra Diagnosis
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "diagnosing",
        step: "diagnosing",
        label: "Mastra Agent Diagnosing",
        stepStatus: "running",
        detail: "Analyzing stack trace and release context...",
      });

      let diag;
      try {
        diag = forceReplay
          ? {
              live: false,
              diagnosis: RECORDED_DEC19_RUN.diagnosis,
              patch: RECORDED_DEC19_RUN.patch,
            }
          : await runMastraDiagnosis({
              message: incident.message,
              stackTrace: incident.stackTrace,
              release: incident.release,
              environment: incident.environment,
            });
      } catch (err: any) {
        await ctx.runMutation(internal.incidents.recordPipelineStep, {
          incidentId,
          status: "diagnosis_failed",
          step: "diagnosing",
          label: "Mastra Agent Failed",
          stepStatus: "failed",
          detail: err?.message
            ? String(err.message).slice(0, 220)
            : "Mastra LLM call failed",
          mode: "live",
        });
        return;
      }

      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "diagnosing",
        step: "diagnosing",
        label: "Mastra Agent Diagnosed",
        stepStatus: "done",
        detail: diag.live
          ? "Diagnosis & patch generated via Mastra"
          : "Recorded real run, Dec 19 (replay — set GROQ_API_KEY for live)",
        diagnosis: diag.diagnosis,
        proposedPatch: diag.patch,
        mode: diag.live ? "live" : "recorded_replay",
      });

      // 2. Daytona Reproduce & Test
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "reproducing",
        step: "reproducing",
        label: "Daytona Sandbox Testing",
        stepStatus: "running",
        detail: "Cloning repo, reproducing bug, and running verification...",
      });

      const daytonaStartMs = Date.now();
      let testResult;
      try {
        testResult = forceReplay
          ? {
              live: false,
              passed: true,
              verified: true,
              reproduced: true,
              verifyMode: "recorded_replay",
              output: RECORDED_DEC19_RUN.testOutput,
              beforeFail: RECORDED_DEC19_RUN.beforeFail,
              afterPass: RECORDED_DEC19_RUN.afterPass,
              patchedFiles: [],
            }
          : await runDaytonaVerification(
          diag.patch,
          incident.targetRepoUrl,
          async (applyError, fileContent, filePath) => {
            const hasGroq = Boolean(process.env.GROQ_API_KEY);
            const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);
            if (!hasGroq && !hasOpenAi) return null;
            const { Agent } = await import("@mastra/core/agent");
            const fixer = new Agent({
              id: "night-shift-diff-fixer",
              name: "Night Shift Diff Fixer",
              instructions:
                "Return ONLY a valid `git apply` unified diff starting with `--- a/` and `+++ b/` that applies cleanly to the exact file content provided.",
              model: hasGroq ? "groq/openai/gpt-oss-120b" : "openai/gpt-4o-mini",
            });
            const res = await fixer.generate(
              `Previous git apply failed with:\n${applyError}\n\nTarget file (${filePath}):\n\`\`\`\n${fileContent}\n\`\`\`\n\nOriginal diagnosis: ${diag.diagnosis}\nReturn ONLY the corrected unified diff.`
            );
            return res.text
              .replace(/^```diff\s*/i, "")
              .replace(/^```\s*/i, "")
              .replace(/```$/i, "")
              .trim();
          }
        );
      } catch (err: any) {
        await ctx.runMutation(internal.incidents.recordPipelineStep, {
          incidentId,
          status: "tests_failed",
          step: "reproducing",
          label: "Daytona Sandbox Failed",
          stepStatus: "failed",
          detail: err?.message
            ? String(err.message).slice(0, 220)
            : "Daytona sandbox execution failed",
        });
        return;
      }

      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: !testResult.passed
          ? "tests_failed"
          : testResult.verifyMode === "syntax"
            ? "unverified"
            : "tests_passed",
        step: "reproducing",
        label: !testResult.passed
          ? "Daytona Tests Failed"
          : testResult.verifyMode === "syntax"
            ? "Daytona Syntax Only (Unverified)"
            : "Daytona Tests Passed",
        stepStatus: !testResult.passed
          ? "failed"
          : testResult.verifyMode === "syntax"
            ? "failed"
            : "done",
        detail: testResult.verifyMode === "unconfigured"
          ? "Daytona not configured — nothing verified; PR blocked."
          : !testResult.live
          ? "Recorded real run, Dec 19 (replay — winit#11, Daytona 3.4s)"
          : !testResult.reproduced
            ? "Tests already passed before the patch — bug not reproduced; PR blocked."
            : testResult.verifyMode === "syntax"
            ? "Only node --check syntax ran (no test/build suite) — marked unverified; PR blocked."
            : "Verified in ephemeral Daytona sandbox",
        testOutput: testResult.output,
        ...(testResult.appliedDiff ? { proposedPatch: testResult.appliedDiff } : {}),
      });

      if (!testResult.passed || testResult.verifyMode === "syntax") return;

      // 3. GitHub PR + Slack
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "opening_pr",
        step: "pr_opened",
        label: "Opening GitHub PR & Notifying Slack",
        stepStatus: "running",
        detail: "Creating pull request and posting summary...",
      });

      const daytonaDurationSec = ((Date.now() - daytonaStartMs) / 1000).toFixed(1);
      const verifiedLine =
        testResult.beforeFail !== undefined && testResult.afterPass !== undefined
          ? `node --test — before: ${testResult.beforeFail} fail → after: ${testResult.afterPass} pass (Daytona, ${daytonaDurationSec}s)`
          : `suite failed before the patch and passed after it (Daytona, ${daytonaDurationSec}s)`;
      const noiseStats = await ctx.runQuery(internal.incidents.getStats, {});

      let delivery;
      try {
        delivery = forceReplay
          ? {
              live: false,
              prUrl: `${RECORDED_DEC19_RUN.prUrl} (recorded real run, Dec 19 — rate-limited)`,
              slackPosted: false,
            }
          : await openPrAndNotifySlack({
          incidentId,
          message: incident.message,
          diagnosis: diag.diagnosis,
          patch: testResult.appliedDiff || diag.patch,
          patchedFiles: testResult.patchedFiles,
          targetRepoUrl: incident.targetRepoUrl,
          sentryUrl: incident.sentryUrl,
          noiseSilenced: noiseStats.filteredNoise,
          verifiedLine,
        });
      } catch (err: any) {
        await ctx.runMutation(internal.incidents.recordPipelineStep, {
          incidentId,
          status: "pr_failed",
          step: "pr_opened",
          label: "GitHub PR / Slack Failed",
          stepStatus: "failed",
          detail: err?.message
            ? String(err.message).slice(0, 220)
            : "GitHub PR / Slack delivery failed",
        });
        return;
      }

      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "pr_opened",
        step: "pr_opened",
        label: "PR Opened & Slack Notified",
        stepStatus: "done",
        detail: delivery.live
          ? "Pull request opened via GitHub API and Slack alerted"
          : "Recorded real run, Dec 19 (replay — winit#11)",
        prUrl: delivery.prUrl,
        slackPosted: delivery.slackPosted,
      });
    } finally {
      const next = await ctx.runQuery(internal.incidents.getNextQueued, {});
      if (next && next._id !== incidentId) {
        await ctx.runMutation(internal.incidents.recordPipelineStep, {
          incidentId: next._id,
          status: "caught",
          step: "caught",
          label: "Caught by Sentry + Drain-Style Clustering",
          stepStatus: "done",
          detail: "Dequeued — starting Night Shift pipeline now.",
        });
        await ctx.scheduler.runAfter(0, internal.pipeline.runOnCallPipeline, {
          incidentId: next._id,
        });
      }
    }
  },
});
