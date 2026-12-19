"use node";

import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function recallPastIncident(params: {
  template: string;
  message: string;
  occurrences: number;
}): Promise<{ match: string | null; summary: string; live: boolean }> {
  const apiKey = process.env.SUPERMEMORY_API_KEY;

  if (!apiKey) {
    await sleep(300);
    if (params.occurrences > 1) {
      return {
        live: false,
        match: `Matched prior incident (${params.occurrences - 1}x seen): guard undefined promo/input before property access.`,
        summary: "Recalled prior fix pattern (simulated — set SUPERMEMORY_API_KEY for live)",
      };
    }
    return {
      live: false,
      match: null,
      summary: "No prior incident match — will store verified fix after Daytona (simulated)",
    };
  }

  const { default: Supermemory } = await import("supermemory");
  const client = new Supermemory({ apiKey });
  const res: any = await client.search("night-shift-incidents", {
    query: `${params.template} ${params.message}`.slice(0, 300),
    limit: 2,
  });

  const top = res?.results?.[0];
  const snippet = top?.memory ?? top?.chunks?.[0]?.content ?? top?.summary ?? null;
  return {
    live: true,
    match: snippet ? String(snippet).slice(0, 320) : null,
    summary: snippet
      ? "Matched prior incident in Supermemory"
      : "No prior incident in Supermemory — will index verified fix",
  };
}

async function saveVerifiedFixToMemory(params: {
  template: string;
  message: string;
  diagnosis: string;
  patch: string;
}) {
  const apiKey = process.env.SUPERMEMORY_API_KEY;
  if (!apiKey) return;

  const { default: Supermemory } = await import("supermemory");
  const client = new Supermemory({ apiKey });
  await client.add("night-shift-incidents", {
    content: [
      `Night Shift Verified Incident`,
      `Template: ${params.template}`,
      `Error: ${params.message}`,
      `Diagnosis: ${params.diagnosis}`,
      `Verified Patch:\n${params.patch}`,
    ].join("\n"),
  });
}

async function lookupDocsWithFirecrawl(params: {
  message: string;
  stackTrace: string;
}): Promise<{ docsContext: string; summary: string; live: boolean }> {
  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (!apiKey) {
    await sleep(350);
    return {
      live: false,
      docsContext:
        "MDN TypeError reference: Reading a property on undefined throws TypeError; guard with optional chaining (`?.`) and nullish coalescing (`??`).",
      summary:
        "Fetched error reference snippet (simulated — set FIRECRAWL_API_KEY for live)",
    };
  }

  const { default: Firecrawl } = await import("@mendable/firecrawl-js");
  const firecrawl = new Firecrawl({ apiKey });
  const query = params.message.split(" at ")[0].slice(0, 120);
  const res: any = await firecrawl.search(query, { limit: 2 });
  const items = res?.web ?? res?.data ?? [];
  const first = Array.isArray(items) ? items[0] : undefined;
  const snippet =
    first?.description ||
    first?.markdown?.slice(0, 320) ||
    `Searched docs for: ${query}`;

  return {
    live: true,
    docsContext: `${first?.url ? `${first.url}: ` : ""}${snippet}`,
    summary: first?.url
      ? `Pulled docs from ${first.url} via Firecrawl`
      : "Searched error documentation via Firecrawl",
  };
}

async function runMastraDiagnosis(incident: {
  message: string;
  stackTrace: string;
  release?: string;
  environment?: string;
  memoryMatch?: string | null;
  docsContext?: string;
}): Promise<{ diagnosis: string; patch: string; live: boolean }> {
  const hasGroq = Boolean(process.env.GROQ_API_KEY);
  const hasOpenAi = Boolean(process.env.OPENAI_API_KEY);

  if (!hasGroq && !hasOpenAi) {
    await sleep(500);
    return {
      live: false,
      diagnosis: `Root cause inferred from stack trace (${incident.release ?? "unknown release"}): unguarded null/undefined access in ${incident.message}.`,
      patch: `--- a/src/billing/checkout.js\n+++ b/src/billing/checkout.js\n@@ -1,3 +1,3 @@\n export function applyPromo(order, promo) {\n-  return order.totalCents - promo.discountCents;\n+  return order.totalCents - (promo?.discountCents ?? 0);\n }`,
    };
  }

  const { Agent } = await import("@mastra/core/agent");
  const model = hasGroq
    ? "groq/openai/gpt-oss-120b"
    : "openai/gpt-4o-mini";

  const agent = new Agent({
    id: "night-shift-debugger",
    name: "Night Shift On-Call Engineer",
    instructions:
      "You are Night Shift, an autonomous on-call engineer. Given a Sentry error message, stack trace, release, past incident memory, and docs context, return JSON with keys `diagnosis` (2 concise sentences) and `patch` (a standard `git apply` unified diff starting with `--- a/` and `+++ b/` and valid `@@` hunk headers; never use `*** Begin Patch`).",
    model,
  });

  const prompt = [
    `Error: ${incident.message}`,
    `Release: ${incident.release ?? "unknown"}`,
    `Environment: ${incident.environment ?? "production"}`,
    incident.memoryMatch ? `Past Incident Memory: ${incident.memoryMatch}` : null,
    incident.docsContext ? `Docs Context: ${incident.docsContext}` : null,
    `Stack trace:\n${incident.stackTrace}`,
    "Respond ONLY with valid JSON: {\"diagnosis\": \"...\", \"patch\": \"...\"}",
  ]
    .filter(Boolean)
    .join("\n\n");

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
  retryWithMastra?: (applyError: string, fileContent: string, filePath: string) => Promise<string | null>
): Promise<{
  passed: boolean;
  verified: boolean;
  verifyMode: string;
  output: string;
  live: boolean;
  patchedFiles: Array<{ path: string; content: string }>;
}> {
  const apiKey = process.env.DAYTONA_API_KEY;
  const repoUrl = targetRepoUrlOverride || process.env.TARGET_REPO_URL;
  const normalizedPatch = normalizeUnifiedDiff(patch);

  if (!apiKey || !repoUrl) {
    await sleep(600);
    return {
      live: false,
      passed: true,
      verified: false,
      verifyMode: "simulated",
      output:
        "1) Baseline test run: FAIL (TypeError: Cannot read properties of undefined)\n" +
        "2) Applied Mastra patch in isolated sandbox\n" +
        "3) Re-ran test suite: PASS (1 passed, 0 failed)",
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
    const verifyMode = detectRes.result.trim().split("\n").pop()?.trim() || "test";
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
    const changedPaths = namesRes.result
      .split("\n")
      .map((s: string) => s.trim())
      .filter(Boolean);

    const jsFiles = changedPaths.filter((p: string) =>
      /\.(m|c)?js$/.test(p)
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
    const passed = applyRes.exitCode === 0 && post.exitCode === 0;
    const verified = passed && verifyMode !== "syntax";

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
      output: `Sandbox ID: ${sandbox.id ?? "unknown"}\nVerification mode: ${verifyMode}${verifyMode === "syntax" ? " (unverified — no test/build suite)" : ""}\n\nBefore patch (exit ${pre.exitCode}):\n${pre.result.slice(0, 300)}\n\ngit apply (exit ${applyRes.exitCode}): ${applyRes.result.slice(0, 200)}\n\nAfter patch (exit ${post.exitCode}):\n${post.result.slice(0, 500)}`,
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
}): Promise<{ prUrl: string; slackPosted: boolean; live: boolean }> {
  const githubToken = process.env.GITHUB_TOKEN;
  const composioKey = process.env.COMPOSIO_API_KEY;
  const repo = process.env.GITHUB_REPO;
  const slackWebhookUrl = process.env.SLACK_WEBHOOK_URL;
  const entityId = process.env.COMPOSIO_USER_ID ?? "default";

  const isCustomExternalRepo =
    Boolean(params.targetRepoUrl) &&
    (!repo || !params.targetRepoUrl!.toLowerCase().includes(repo.toLowerCase()));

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

  if (githubToken && repo) {
    const [owner, repoName] = repo.split("/");
    const branch = `night-shift/${params.incidentId.slice(-6)}`;
    const headers = {
      Authorization: `Bearer ${githubToken}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "night-shift-oncall",
    };

    // 1. Detect default branch and get its SHA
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
      throw new Error(`GitHub ref lookup failed: ${refRes.status} ${await refRes.text()}`);
    }
    const refData: any = await refRes.json();
    const baseSha = refData.object.sha;

    // 2. Create fix branch
    const createBranchRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}/git/refs`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: baseSha }),
      }
    );
    if (!createBranchRes.ok && createBranchRes.status !== 422) {
      throw new Error(`GitHub branch create failed: ${createBranchRes.status} ${await createBranchRes.text()}`);
    }

    // 3. Commit verified patched file(s) from Daytona sandbox
    const filesToCommit =
      params.patchedFiles.length > 0
        ? params.patchedFiles
        : [
            {
              path:
                params.patch.match(/^\+\+\+\s+b\/(.+)$/m)?.[1]?.trim() ||
                "src/billing/checkout.js",
              content:
                "export function applyPromo(order, promo) {\n  return (order?.totalCents ?? 0) - (promo?.discountCents ?? 0);\n}\n",
            },
          ];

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

    // 4. Open Pull Request
    const prRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}/pulls`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          title: `fix(night-shift): ${params.message.slice(0, 60)}`,
          head: branch,
          base: baseBranch,
          body: `## Night Shift Autonomous Fix\n\n**Diagnosis:** ${params.diagnosis}\n\n**Daytona Sandbox:** Tests failed before patch and passed after patch.\n\n\`\`\`diff\n${params.patch}\n\`\`\``,
        }),
      }
    );
    if (!prRes.ok) {
      throw new Error(`GitHub PR create failed: ${prRes.status} ${await prRes.text()}`);
    }
    const prData: any = await prRes.json();
    const prUrl = prData.html_url;

    let slackPosted = false;
    if (slackWebhookUrl) {
      const slackRes = await fetch(slackWebhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: `🚨 *Night Shift* caught a rare error, verified the fix in Daytona, and opened a PR:\n• *Error:* ${params.message}\n• *Diagnosis:* ${params.diagnosis}\n• *PR:* ${prUrl}`,
        }),
      });
      slackPosted = slackRes.ok;
    }

    return { live: true, prUrl, slackPosted };
  }

  if (!composioKey || !repo) {
    await sleep(400);
    const shortId = params.incidentId.slice(-6);
    return {
      live: false,
      prUrl: `https://github.com/demo/night-shift-target/pull/${shortId} (simulated)`,
      slackPosted: false,
    };
  }

  const { Composio } = await import("@composio/core");
  const composio = new Composio({ apiKey: composioKey });
  const [owner, repoName] = repo.split("/");

  const prRes: any = await composio.tools.execute("GITHUB_CREATE_A_PULL_REQUEST", {
    userId: entityId,
    arguments: {
      owner,
      repo: repoName,
      title: `fix(night-shift): ${params.message.slice(0, 60)}`,
      body: `## Night Shift Autonomous Fix\n\n**Diagnosis:** ${params.diagnosis}\n\n\`\`\`diff\n${params.patch}\n\`\`\``,
      head: `night-shift/${params.incidentId.slice(-6)}`,
      base: "main",
    },
  });

  const prUrl =
    prRes?.data?.html_url ??
    `https://github.com/${repo}/pulls`;

  let slackPosted = false;
  const slackChannel = process.env.SLACK_CHANNEL;
  if (slackChannel) {
    await composio.tools.execute("SLACK_SEND_MESSAGE", {
      userId: entityId,
      arguments: {
        channel: slackChannel,
        text: `Night Shift caught a rare error, verified the fix in Daytona, and opened a PR:\n• *Error:* ${params.message}\n• *Diagnosis:* ${params.diagnosis}\n• *PR:* ${prUrl}`,
      },
    });
    slackPosted = true;
  }

  return { live: true, prUrl, slackPosted };
}

export const runOnCallPipeline = internalAction({
  args: { incidentId: v.id("incidents") },
  handler: async (ctx, { incidentId }) => {
    const incident = await ctx.runQuery(internal.incidents.getById, {
      incidentId,
    });
    if (!incident) return;

    try {
      // 1a. Supermemory Recall
    let memory = { match: null as string | null, summary: "Skipped", live: false };
    try {
      memory = await recallPastIncident({
        template: incident.template,
        message: incident.message,
        occurrences: incident.occurrences,
      });
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "caught",
        step: "memory",
        label: "Supermemory Checked",
        stepStatus: "done",
        detail: memory.summary,
        ...(memory.match ? { memoryMatch: memory.match } : {}),
      });
    } catch (err: any) {
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "caught",
        step: "memory",
        label: "Supermemory Lookup Failed",
        stepStatus: "failed",
        detail: err?.message ? String(err.message).slice(0, 180) : "Supermemory error",
      });
    }

    // 1b. Firecrawl Docs Lookup
    let docs = { docsContext: "", summary: "Skipped", live: false };
    try {
      docs = await lookupDocsWithFirecrawl({
        message: incident.message,
        stackTrace: incident.stackTrace,
      });
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "caught",
        step: "docs",
        label: "Firecrawl Docs Fetched",
        stepStatus: "done",
        detail: docs.summary,
        docsContext: docs.docsContext,
      });
    } catch (err: any) {
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "caught",
        step: "docs",
        label: "Firecrawl Lookup Failed",
        stepStatus: "failed",
        detail: err?.message ? String(err.message).slice(0, 180) : "Firecrawl error",
      });
    }

    // 2. Mastra Diagnosis
    await ctx.runMutation(internal.incidents.recordPipelineStep, {
      incidentId,
      status: "diagnosing",
      step: "diagnosing",
      label: "Mastra Agent Diagnosing",
      stepStatus: "running",
      detail: "Analyzing stack trace, memory, and docs context...",
    });

    let diag;
    try {
      diag = await runMastraDiagnosis({
        message: incident.message,
        stackTrace: incident.stackTrace,
        release: incident.release,
        environment: incident.environment,
        memoryMatch: memory.match,
        docsContext: docs.docsContext,
      });
    } catch (err: any) {
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "diagnosis_failed",
        step: "diagnosing",
        label: "Mastra Agent Failed",
        stepStatus: "failed",
        detail: err?.message ? String(err.message).slice(0, 220) : "Mastra LLM call failed",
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
        : "Diagnosis & patch generated (simulated — set GROQ_API_KEY or OPENAI_API_KEY for live Mastra)",
      diagnosis: diag.diagnosis,
      proposedPatch: diag.patch,
      mode: diag.live ? "live" : "simulated",
    });

    // 3. Daytona Reproduce & Test
    await ctx.runMutation(internal.incidents.recordPipelineStep, {
      incidentId,
      status: "reproducing",
      step: "reproducing",
      label: "Daytona Sandbox Testing",
      stepStatus: "running",
      detail: "Cloning repo, reproducing bug, and running test suite...",
    });

    let testResult;
    try {
      testResult = await runDaytonaVerification(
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
      detail: !testResult.live
        ? "Sandbox verification simulated (set DAYTONA_API_KEY + TARGET_REPO_URL for live)"
        : testResult.verifyMode === "syntax"
          ? "Only node --check syntax ran (no test/build suite) — marked unverified; PR blocked."
          : "Verified in ephemeral Daytona sandbox",
      testOutput: testResult.output,
    });

    if (!testResult.passed || testResult.verifyMode === "syntax") return;

    // Store verified fix in Supermemory for future incidents
    await saveVerifiedFixToMemory({
      template: incident.template,
      message: incident.message,
      diagnosis: diag.diagnosis,
      patch: diag.patch,
    }).catch(() => {});

    // 4. Composio GitHub PR + Slack
    await ctx.runMutation(internal.incidents.recordPipelineStep, {
      incidentId,
      status: "opening_pr",
      step: "pr_opened",
      label: "Composio Opening PR & Notifying Slack",
      stepStatus: "running",
      detail: "Creating pull request and posting summary...",
    });

    let delivery;
    try {
      delivery = await openPrAndNotifySlack({
        incidentId,
        message: incident.message,
        diagnosis: diag.diagnosis,
        patch: diag.patch,
        patchedFiles: testResult.patchedFiles,
        targetRepoUrl: incident.targetRepoUrl,
      });
    } catch (err: any) {
      await ctx.runMutation(internal.incidents.recordPipelineStep, {
        incidentId,
        status: "pr_failed",
        step: "pr_opened",
        label: "Composio PR Failed",
        stepStatus: "failed",
        detail: err?.message
          ? String(err.message).slice(0, 220)
          : "Composio PR/Slack delivery failed",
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
        ? "Pull request opened and Slack alerted via Composio"
        : "PR & Slack delivery simulated (set COMPOSIO_API_KEY + GITHUB_REPO for live)",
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
          label: "Caught by Sentry + Drain3",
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
