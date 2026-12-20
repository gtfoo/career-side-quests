import { currentUser } from "@/auth";
import { LIMITS, check, tooMany } from "@/lib/ratelimit";
import { mayUseVoice, voiceStatus } from "@/lib/voice/gate";
import { numberTurns, type Turn } from "@/lib/pipeline/debrief";
import { scoreInterview } from "@/lib/pipeline/debriefScore";
import type { JobTarget, RequirementMatch } from "@/lib/schema";

/**
 * Score a mock interview. The transcript arrives from the browser, which heard
 * every line during the call; it is scored and dropped — nothing here writes
 * it anywhere. ElevenLabs keeps nothing either (zero-retention agents), so
 * after this returns the only copy is the user's own quotes in their browser.
 */
export const maxDuration = 120;

const MAX_TURNS = 200;
const MAX_TURN_CHARS = 2000;

export async function POST(request: Request) {
  if (!voiceStatus().on) {
    return Response.json({ ok: false, message: "not found" }, { status: 404 });
  }
  const user = await currentUser();
  if (!user) {
    return Response.json({ ok: false, message: "Sign in to score an interview." }, { status: 401 });
  }
  // Same allowlist as the call itself: scoring an interview is a paid model
  // call, and nobody off the list can have had one to score.
  if (!mayUseVoice(user.email)) {
    return Response.json(
      { ok: false, message: "Voice practice is invite-only for now." },
      { status: 403 },
    );
  }
  const rate = check(`debrief:${user.id}`, LIMITS.debrief);
  if (!rate.ok) return tooMany(rate, "debriefs");

  let body: {
    target?: JobTarget;
    matches?: RequirementMatch[];
    askedIds?: string[];
    turns?: Turn[];
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, message: "expected JSON" }, { status: 400 });
  }

  const target = body.target;
  if (!target?.requirements?.length || !Array.isArray(body.matches)) {
    return Response.json({ ok: false, message: "No read to score against." }, { status: 400 });
  }
  const askedIds = (Array.isArray(body.askedIds) ? body.askedIds : [])
    .filter((x): x is string => typeof x === "string")
    .slice(0, 20);
  // Re-numbered here: ids and roles are what the validator trusts, so they
  // come from the server, not from the client.
  const turns = numberTurns(
    (Array.isArray(body.turns) ? body.turns : []).slice(0, MAX_TURNS).map((t) => ({
      role: t?.role === "user" ? ("user" as const) : ("agent" as const),
      text: typeof t?.text === "string" ? t.text.slice(0, MAX_TURN_CHARS) : "",
      t: Number.isFinite(t?.t) ? t.t : 0,
      end: Number.isFinite(t?.end) ? t.end : undefined,
    })),
  );
  if (!askedIds.length || !turns.some((t) => t.role === "user")) {
    return Response.json(
      { ok: false, message: "There's nothing you said in that call to score." },
      { status: 400 },
    );
  }

  try {
    const debrief = await scoreInterview({ target, cvMatches: body.matches, askedIds, turns });
    return Response.json({ ok: true, debrief });
  } catch (err) {
    console.error("[debrief] scoring failed", err);
    const message = err instanceof Error ? err.message : String(err);
    return Response.json(
      {
        ok: false,
        message: /SpendBlocked|Blocked before calling a model/i.test(message)
          ? "Model calls are switched off on this server."
          : "Could not score the interview. Try again in a moment.",
      },
      { status: 502 },
    );
  }
}
