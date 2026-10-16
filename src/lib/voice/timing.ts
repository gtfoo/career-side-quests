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

/** A transcript as plain text, timed, for pasting anywhere. */
export function transcriptText(captions: Caption[], agentLabel: string): string {
  const replies = captions.map((c) => c.afterText).filter((x): x is number => x !== undefined);
  const lines = captions.map((c) => {
    const who = c.role === "user" ? "you" : agentLabel;
    const delay =
      c.role === "agent" && c.afterText !== undefined
        ? ` (replied ${c.afterText.toFixed(1)}s after your words were transcribed${
            c.afterVoice !== undefined ? `, ~${c.afterVoice.toFixed(1)}s after you stopped speaking` : ""
          })`
        : "";
    return `[${stamp(c.at)}] ${who}${delay}: ${c.text}`;
  });
  const summary = replies.length
    ? [`Reply latency after transcription: median ${median(replies).toFixed(1)}s, slowest ${Math.max(...replies).toFixed(1)}s, over ${replies.length} replies.`, ""]
    : [];
  return [...summary, ...lines].join("\n");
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
  if (t.afterText === undefined) return "";
  return ` (replied ${t.afterText.toFixed(1)}s after your words were transcribed${
    t.afterVoice !== undefined ? `, ~${t.afterVoice.toFixed(1)}s after you stopped speaking` : ""
  })`;
}

/** A saved interview as plain text, timed, for pasting anywhere. */
export function turnsText(turns: Turn[], agentLabel: string): string {
  const replies = turns.map((t) => t.afterText).filter((x): x is number => x !== undefined);
  const summary = replies.length
    ? [`Reply latency after transcription: median ${median(replies).toFixed(1)}s, slowest ${Math.max(...replies).toFixed(1)}s, over ${replies.length} replies.`, ""]
    : [];
  return [
    ...summary,
    ...turns.map((t) => `[${stamp(t.t)}] ${t.role === "user" ? "you" : agentLabel}${turnTiming(t)}: ${t.text}`),
  ].join("\n");
}
