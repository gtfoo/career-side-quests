import { currentUser } from "@/auth";
import { LIMITS, check, tooMany } from "@/lib/ratelimit";
import { agentId, mayUseVoice, voiceStatus } from "@/lib/voice/gate";
import { coachBrief, debriefBrief, interviewPlan, type ReadForVoice } from "@/lib/voice/brief";
import { numberTurns, type Debrief, type Turn } from "@/lib/pipeline/debrief";
import { conversationToken } from "@/lib/voice/elevenlabs";
import { keepsDataFor } from "@/lib/store/kept";

/**
 * Start a voice call: mint a conversation token for one private agent, and
 * build what the agent is told from the read.
 *
 * The read comes from the browser, because that is where reads live — nothing
 * about it is stored here. The briefs are still built on the server so the
 * rules about what an agent may be told (fencing, trimming, which requirements
 * an interview covers) live in one tested place, not in client code.
 */
export async function POST(request: Request) {
  // 404 when off, like the passkey endpoint: a flag-gated route should not
  // confirm the flag's state. The privacy gate is part of this check.
  if (!voiceStatus().on) {
    return Response.json({ ok: false, message: "not found" }, { status: 404 });
  }

  const user = await currentUser();
  if (!user) {
    return Response.json(
      { ok: false, message: "Sign in to use the voice coach." },
      { status: 401 },
    );
  }
  // Allowlisted accounts only. Checked before anything is minted, so a
  // refused caller costs nothing — not even a rate-limit slot.
  if (!mayUseVoice(user.email)) {
    return Response.json(
      { ok: false, message: "Voice practice is invite-only for now." },
      { status: 403 },
    );
  }
  // Per account rather than per IP: each call is billed by the minute.
  const rate = check(`voice:${user.id}`, LIMITS.voice);
  if (!rate.ok) return tooMany(rate, "calls");
  // The owner's calls go to agents that ElevenLabs keeps and evaluates; every
  // other account's go to the zero-retention ones. Keyed on the allowlist,
  // never on "signed in", like owner mode itself.
  const owner = keepsDataFor(user.email);

  let body: { kind?: string; read?: ReadForVoice; debrief?: Debrief; turns?: Turn[]; short?: boolean };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, message: "expected JSON" }, { status: 400 });
  }
  const read = body.read;
  if (
    !read?.target?.requirements?.length ||
    !Array.isArray(read.assessment?.matches)
  ) {
    return Response.json({ ok: false, message: "No read to talk about." }, { status: 400 });
  }

  try {
    if (body.kind === "coach") {
      const { token } = await conversationToken(agentId("coach", owner)!);
      return Response.json({ ok: true, conversationToken: token, dynamicVariables: coachBrief(read) });
    }
    if (body.kind === "debrief") {
      // The coach reviewing an interview: the findings the debrief kept, and
      // the transcript, which lives in the user's browser and is sent only
      // for this call.
      if (!Array.isArray(body.debrief?.findings) || !Array.isArray(body.turns)) {
        return Response.json({ ok: false, message: "No interview to review." }, { status: 400 });
      }
      const turns = numberTurns(
        body.turns.slice(0, 200).map((t) => ({
          role: t?.role === "user" ? ("user" as const) : ("agent" as const),
          text: typeof t?.text === "string" ? t.text.slice(0, 2000) : "",
          t: Number.isFinite(t?.t) ? t.t : 0,
      end: Number.isFinite(t?.end) ? t.end : undefined,
        })),
      );
      const { token } = await conversationToken(agentId("coach", owner)!);
      return Response.json({
        ok: true,
        conversationToken: token,
        dynamicVariables: debriefBrief(read, body.debrief!, turns, { short: body.short === true }),
      });
    }
    if (body.kind === "interview") {
      const plan = interviewPlan(read, { short: body.short === true });
      const { token } = await conversationToken(agentId("hiring_manager", owner)!);
      return Response.json({
        ok: true,
        conversationToken: token,
        dynamicVariables: plan.dynamicVariables,
        plan: { askedIds: plan.askedIds },
      });
    }
    return Response.json({ ok: false, message: "unknown call kind" }, { status: 400 });
  } catch (err) {
    console.error("[voice] could not start a call", err);
    return Response.json(
      { ok: false, message: "Could not start the call. Try again in a moment." },
      { status: 502 },
    );
  }
}
