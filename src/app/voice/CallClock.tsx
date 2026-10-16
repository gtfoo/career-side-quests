"use client";

import { useEffect, useRef, useState } from "react";
import { useConversationControls, useConversationStatus } from "@elevenlabs/react";

/**
 * The call's clock, for both sides.
 *
 * The person sees elapsed time and what is left, turning amber near the
 * target and red near the hard limit — the cue they get while they are still
 * talking, which the agent cannot give (if it spoke over them, ElevenLabs
 * would treat their voice as interrupting it and stop it).
 *
 * The agent gets "Time check:" notes as contextual updates at each cue, which
 * reach it at its next turn without interrupting anyone. Its prompt also reads
 * {{system__call_duration_secs}}; these are a backstop for a long answer that
 * keeps it from seeing the clock until late.
 */
export type Cue = { at: number; note: string };

export function CallClock({ limit, target, cues }: { limit: number; target: number; cues: Cue[] }) {
  const { status } = useConversationStatus();
  const { sendContextualUpdate } = useConversationControls();
  const started = useRef<number | null>(null);
  const sent = useRef(new Set<number>());
  const [secs, setSecs] = useState(0);

  useEffect(() => {
    if (status !== "connected") {
      started.current = null;
      sent.current = new Set();
      setSecs(0);
      return;
    }
    started.current = Date.now();
    const t = setInterval(() => {
      const s = Math.floor((Date.now() - (started.current ?? Date.now())) / 1000);
      setSecs(s);
      for (const c of cues) {
        if (s >= c.at && !sent.current.has(c.at)) {
          sent.current.add(c.at);
          try {
            sendContextualUpdate(`Time check: ${c.note}`);
          } catch {
            /* the call just ended */
          }
        }
      }
    }, 1000);
    return () => clearInterval(t);
  }, [status, cues, sendContextualUpdate]);

  if (status !== "connected") return null;
  const left = Math.max(0, limit - secs);
  const tone = secs >= limit - 300 ? "text-[var(--color-block)]" : secs >= target ? "text-[var(--color-gap)]" : "text-[var(--color-faint)]";
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`;
  return (
    <span className={`text-center font-mono text-[11px] tracking-wider ${tone}`} aria-live="off">
      {mmss(secs)} · {left <= 300 ? `${Math.ceil(left / 60)} min left — time to wrap up` : `about ${Math.round(left / 60)} min left`}
    </span>
  );
}

/** The interview: about 20 minutes, cut off at 30. */
export const INTERVIEW_CLOCK = {
  limit: 1800,
  target: 1200,
  cues: [
    { at: 1080, note: "18 minutes in. Mention there are about ten minutes left, and keep questions short." },
    { at: 1380, note: "23 minutes in. Say you are nearly out of time and ask one last question." },
    { at: 1560, note: "26 minutes in; the call is cut off at 30. At your next turn, thank them and close the interview, even mid-plan." },
  ],
};

/** The coach: about 15 minutes, cut off at 25. */
export const COACH_CLOCK = {
  limit: 1500,
  target: 900,
  cues: [
    { at: 1200, note: "20 minutes in. Start no new points; name the one thing to practise and wrap up." },
    { at: 1380, note: "23 minutes in; the call is cut off at 25. Close at your next turn." },
  ],
};
