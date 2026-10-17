import type { Turn } from "@/lib/pipeline/debrief";

/**
 * Transcript timing, as text. Pure, so it is tested without a call; the
 * measuring happens in src/app/voice/useCallLog.ts.
 */

export type Caption = {
  role: "user" | "agent";
  text: string;
  /** Seconds into the call the line arrived. */
  at: number;
  /** User lines: seconds into the call when the floor passed to them. */
  floorAt?: number;
  /** Agent lines: seconds from the user's words arriving as text to this reply's voice starting. */
  afterText?: number;
  /** Agent lines: seconds from the user last speaking (mic level) to this reply's voice starting. */
  afterVoice?: number;
  /** User lines: seconds from the floor passing to them to their voice starting (mic level). */
  thinkSecs?: number;
  /** User lines: silences of PAUSE_SECS or more in the middle of the answer, in seconds (mic level). */
  pauses?: number[];
};

/** A silence this long mid-answer is recorded as a pause. Shorter is breathing. */
export const PAUSE_SECS = 2.5;

/** m:ss.s — tenths, because latency lives below the second. */
export function stamp(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
}

/**
 * How long the user waited for a reply. The mic-based measure (afterVoice)
 * leads: on real calls ElevenLabs delivers the user's final transcript as the
 * agent starts speaking, so afterText reads ~0s and cannot see the wait
 * (found on the owner's first full round, 2026-10-17). afterText is the
 * fallback only where no mic timing exists. ElevenLabs' own per-turn metrics
 * on /admin are the authority on where the time went.
 */
export function waitOf(x: { afterText?: number; afterVoice?: number }): number | undefined {
  return x.afterVoice ?? x.afterText;
}

function delayText(x: { afterText?: number; afterVoice?: number }): string {
  if (x.afterVoice !== undefined) return ` (~${x.afterVoice.toFixed(1)}s after you stopped speaking)`;
  if (x.afterText !== undefined) return ` (replied ${x.afterText.toFixed(1)}s after your words were transcribed)`;
  return "";
}

function waitSummary(waits: number[]): string[] {
  return waits.length
    ? [`Reply wait after you stopped speaking: median ${median(waits).toFixed(1)}s, slowest ${Math.max(...waits).toFixed(1)}s, over ${waits.length} replies.`, ""]
    : [];
}

/** A transcript as plain text, timed, for pasting anywhere. */
export function transcriptText(captions: Caption[], agentLabel: string): string {
  const waits = captions.filter((c) => c.role === "agent").map(waitOf).filter((x): x is number => x !== undefined);
  const lines = captions.map((c) => {
    const who = c.role === "user" ? "you" : agentLabel;
    return `[${stamp(c.at)}] ${who}${c.role === "agent" ? delayText(c) : ""}: ${c.text}`;
  });
  return [...waitSummary(waits), ...lines].join("\n");
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** One saved turn's timing, in words: an answer's span, or a reply's delay. */
export function turnTiming(t: Turn): string {
  if (t.role === "user") {
    return t.end !== undefined && t.end > t.t ? ` (answer ${stamp(t.t)}–${stamp(t.end)}, ${t.end - t.t}s)` : "";
  }
  return delayText(t);
}

/** A saved interview as plain text, timed, for pasting anywhere. */
export function turnsText(turns: Turn[], agentLabel: string): string {
  const waits = turns.filter((t) => t.role === "agent").map(waitOf).filter((x): x is number => x !== undefined);
  return [
    ...waitSummary(waits),
    ...turns.map((t) => `[${stamp(t.t)}] ${t.role === "user" ? "you" : agentLabel}${turnTiming(t)}: ${t.text}`),
  ].join("\n");
}
