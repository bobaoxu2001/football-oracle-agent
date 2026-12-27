import { parseAgentInput } from "@/lib/agent-input";
import { NextResponse } from "next/server";
import { runAgent } from "@/lib/agent";
import {
  AiRouteTimeoutError,
  aiRequestFingerprint,
  anonymousRateLimitKey,
  readBoundedJson,
  RequestBodyTooLargeError,
  requestBodyTooLarge,
  runAiRequestDeduplicated,
  takeDurablePublicAiRateLimit,
  withAiRouteTimeout,
} from "@/lib/match-forecast/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/agent/predict
 * Body: { query: string, isFollowUp?: boolean, contextTeams?: string[], language?: string }
 * Runs the full agent pipeline and returns an AgentResponse.
 */
export async function POST(req: Request) {
  if (requestBodyTooLarge(req)) {
    return NextResponse.json({ error: "REQUEST_TOO_LARGE" }, { status: 413 });
  }
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0] ?? null;
  const rate = await takeDurablePublicAiRateLimit("legacy-agent", anonymousRateLimitKey(forwarded), Date.now(), 8);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: "RATE_LIMITED", message: "Too many agent requests. Please retry shortly." },
      { status: 429, headers: { "Retry-After": String(rate.retryAfterSeconds) } }
    );
  }
  try {
    let body: unknown;
    try {
      body = await readBoundedJson<unknown>(req);
    } catch (error) {
      if (error instanceof RequestBodyTooLargeError) throw error;
    }
    const parsed = parseAgentInput(body);
    if ("error" in parsed) {
      const error = parsed.error === "missing" ? "Missing 'query'." : "Query too long.";
      return NextResponse.json({ error }, { status: 400 });
    }
    const { input } = parsed;
    const response = await runAiRequestDeduplicated(
      aiRequestFingerprint("legacy-agent", input),
      () => withAiRouteTimeout(runAgent(input), 25_000)
    );

    const headers = {
      "Cache-Control": "private, no-store",
      "X-RateLimit-Limit": String(rate.limit),
      "X-RateLimit-Remaining": String(rate.remaining),
    };
    if (response.productionRefusal) {
      return NextResponse.json(
        {
          ...response,
          error: response.productionRefusal.code,
          message: response.productionRefusal.message,
        },
        { status: response.productionRefusal.status, headers }
      );
    }

    return NextResponse.json(response, { headers });
  } catch (err) {
    if (err instanceof RequestBodyTooLargeError) {
      return NextResponse.json({ error: "REQUEST_TOO_LARGE" }, { status: 413 });
    }
    if (err instanceof AiRouteTimeoutError) {
      return NextResponse.json(
        { error: "AGENT_TIMEOUT", message: "The agent timed out safely. Please try again." },
        { status: 504 }
      );
    }
    console.error("[/api/agent/predict] error:", err);
    return NextResponse.json(
      { error: "AGENT_UNAVAILABLE", message: "The agent is temporarily unavailable." },
      { status: 503 }
    );
  }
}
