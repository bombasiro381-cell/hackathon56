import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

function extractSentryPayload(body: any): {
  message: string;
  stackTrace: string;
  release?: string;
  environment?: string;
  level: string;
  breadcrumbs?: Array<{
    category?: string;
    message?: string;
    timestamp?: number;
  }>;
} {
  // Supports Sentry Issue Alert webhooks, Sentry Event webhooks, and direct test JSON
  const event = body?.data?.event ?? body?.event ?? body ?? {};
  const issue = body?.data?.issue ?? {};

  const exceptionValues = event?.exception?.values ?? [];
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
    .map(
      (f: any) =>
        `  at ${f.function || "<anonymous>"} (${f.filename || f.abs_path || "unknown"}:${f.lineno ?? "?"})`
    )
    .join("\n");

  const stackTrace =
    formattedFrames ||
    body?.stackTrace ||
    (firstException?.type
      ? `${firstException.type}: ${message}`
      : `Error: ${message}`);

  const rawBreadcrumbs = event?.breadcrumbs?.values ?? event?.breadcrumbs ?? [];
  const breadcrumbs = Array.isArray(rawBreadcrumbs)
    ? rawBreadcrumbs.slice(-5).map((b: any) => ({
        category: typeof b.category === "string" ? b.category : undefined,
        message: typeof b.message === "string" ? b.message : undefined,
        timestamp: typeof b.timestamp === "number" ? b.timestamp : undefined,
      }))
    : undefined;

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
    let body: any;
    try {
      body = await request.json();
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
