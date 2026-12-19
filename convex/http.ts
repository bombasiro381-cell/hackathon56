import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

async function verifySentrySignature(
  rawBody: string,
  signature: string | null,
  secret: string | undefined
): Promise<boolean> {
  if (!secret) return true;
  if (!signature) return false;

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBytes = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const expectedHex = Array.from(new Uint8Array(sigBytes))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  const provided = signature.trim().toLowerCase();
  if (provided.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < expectedHex.length; i++) {
    diff |= provided.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  }
  return diff === 0;
}

function extractSentryPayload(body: any): {
  message: string;
  stackTrace: string;
  release?: string;
  environment?: string;
  level: string;
  sentryUrl?: string;
  breadcrumbs?: Array<{
    category?: string;
    message?: string;
    timestamp?: number;
  }>;
} {
  const event = body?.data?.event ?? body?.data?.error ?? body?.event ?? body ?? {};
  const issue = body?.data?.issue ?? {};

  const entryException = Array.isArray(event?.entries)
    ? event.entries.find((e: any) => e?.type === "exception")?.data?.values
    : undefined;
  const exceptionValues =
    event?.exception?.values ??
    (Array.isArray(event?.exception) ? event.exception : undefined) ??
    entryException ??
    [];
  const firstException = exceptionValues[0];

  const message =
    firstException?.value ||
    event?.title ||
    event?.message ||
    issue?.title ||
    body?.message ||
    "Unknown Sentry error";

  const frames = firstException?.stacktrace?.frames ?? [];
  const formattedFrames = frames
    .slice(-8)
    .reverse()
    .map((f: any) => {
      const rawFile = String(f.filename || f.abs_path || "unknown");
      const cleanFile = rawFile.replace(/^app:\/\/\//, "");
      return `  at ${f.function || "<anonymous>"} (${cleanFile}:${f.lineno ?? "?"})`;
    })
    .join("\n");

  const culpritFallback =
    event?.culprit || event?.location || event?.metadata?.filename
      ? `\n  at ${event?.culprit || "unknown"} (${event?.metadata?.filename || event?.location || "unknown"})`
      : "";

  const headerLine = firstException?.type
    ? `${firstException.type}: ${message}`
    : `Error: ${message}`;

  const stackTrace = formattedFrames
    ? `${headerLine}\n${formattedFrames}`
    : body?.stackTrace || `${headerLine}${culpritFallback}`;

  if (!formattedFrames) {
    console.log(
      "Sentry webhook had no exception frames. body keys:",
      Object.keys(body || {}).join(","),
      "event keys:",
      Object.keys(event || {}).join(","),
      "snippet:",
      JSON.stringify(event).slice(0, 1000)
    );
  }

  const rawBreadcrumbs = event?.breadcrumbs?.values ?? event?.breadcrumbs ?? [];
  const breadcrumbs = Array.isArray(rawBreadcrumbs)
    ? rawBreadcrumbs.slice(-5).map((b: any) => ({
        category: typeof b.category === "string" ? b.category : undefined,
        message: typeof b.message === "string" ? b.message : undefined,
        timestamp: typeof b.timestamp === "number" ? b.timestamp : undefined,
      }))
    : undefined;

  const eventId =
    typeof event?.event_id === "string"
      ? event.event_id
      : typeof event?.id === "string"
        ? event.id
        : undefined;
  const orgSlug = process.env.SENTRY_ORG_SLUG || "samhith-nadig";
  const projectSlug =
    (typeof issue?.project?.slug === "string" ? issue.project.slug : undefined) ||
    process.env.SENTRY_PROJECT_SLUG ||
    "night-shift";

  return {
    message: String(message),
    stackTrace: String(stackTrace),
    release:
      typeof event?.release === "string"
        ? event.release
        : typeof body?.release === "string"
          ? body.release
          : undefined,
    environment:
      typeof event?.environment === "string"
        ? event.environment
        : typeof body?.environment === "string"
          ? body.environment
          : undefined,
    level: typeof event?.level === "string" ? event.level : "error",
    sentryUrl:
      (typeof issue?.web_url === "string" ? issue.web_url : undefined) ||
      (typeof event?.web_url === "string" ? event.web_url : undefined) ||
      (typeof body?.url === "string" ? body.url : undefined) ||
      (event?.issue_id !== undefined && event?.issue_id !== null
        ? `https://${orgSlug}.sentry.io/issues/${event.issue_id}/`
        : eventId
          ? `https://${orgSlug}.sentry.io/organizations/${orgSlug}/projects/${projectSlug}/events/${eventId}/`
          : undefined),
    breadcrumbs,
  };
}

http.route({
  path: "/health",
  method: "GET",
  handler: httpAction(async () => {
    return new Response(JSON.stringify({ ok: true, service: "night-shift" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

http.route({
  path: "/sentry-webhook",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    const signature =
      request.headers.get("sentry-hook-signature") ??
      request.headers.get("x-sentry-hook-signature") ??
      request.headers.get("x-servicehook-signature");
    const secret = process.env.SENTRY_WEBHOOK_SECRET;

    const valid = await verifySentrySignature(rawBody, signature, secret);
    if (!valid) {
      const headerKeys: string[] = [];
      request.headers.forEach((_v, k) => headerKeys.push(k));
      console.warn("Sentry webhook 401. Header keys:", headerKeys.join(", "));
      return new Response(
        JSON.stringify({ error: "Invalid sentry-hook-signature" }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }

    let body: any;
    try {
      body = JSON.parse(rawBody);
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON payload" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }

    const parsed = extractSentryPayload(body);
    const result = await ctx.runMutation(
      internal.incidents.ingestFromWebhook,
      parsed
    );

    return new Response(JSON.stringify({ ok: true, ...result }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }),
});

export default http;
