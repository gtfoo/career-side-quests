"use client";

import { useEffect, useRef, useState } from "react";
import { useConversationControls, useConversationStatus } from "@elevenlabs/react";
import * as local from "@/lib/store/local";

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

export function CallClock({
  limit,
  target,
  cues,
  endAtLimit,
}: {
  limit: number;
  target: number;
  cues: Cue[];
  /**
   * End the call from the page at `limit`. The short rounds need it: the
   * agents' own cut-off is set for the full-length call.
   */
  endAtLimit?: boolean;
}) {
  const { status } = useConversationStatus();
  const { sendContextualUpdate, endSession } = useConversationControls();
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
      if (endAtLimit && s >= limit) {
        clearInterval(t);
        void endSession();
        return;
      }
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
  }, [status, cues, sendContextualUpdate, endSession, endAtLimit, limit]);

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

/** The short test round's interview: one question, ended by the page at 7 minutes. */
export const INTERVIEW_SHORT_CLOCK = {
  limit: 420,
  target: 300,
  endAtLimit: true,
  cues: [
    { at: 240, note: "4 minutes in. If you have not asked the reflection question, ask it now; then close." },
    { at: 330, note: "5 and a half minutes in; the call ends at 7. Thank them and close at your next turn." },
  ],
};

/** The short test round's review: the CV and the one question, ended at 10 minutes. */
export const COACH_SHORT_CLOCK = {
  limit: 600,
  target: 420,
  endAtLimit: true,
  cues: [
    { at: 420, note: "7 minutes in. Finish the current point, then close: the one thing to practise, and Re-check my fit if they changed anything." },
    { at: 540, note: "9 minutes in; the call ends at 10. Close at your next turn." },
  ],
};

/**
 * The short-test-round switch, remembered on this device and shared by the
 * interview and the review. Off by default: the full round is the product;
 * this exists so a change can be tried in minutes, not fifty.
 */
export function useShortRound(): [boolean, (v: boolean) => void] {
  const [short, setShort] = useState(false);
  useEffect(() => setShort(Boolean(local.load()?.shortRound)), []);
  return [
    short,
    (v: boolean) => {
      setShort(v);
      local.save({ shortRound: v });
    },
  ];
}

export function ShortRoundSwitch({ short, onChange, what }: { short: boolean; onChange: (v: boolean) => void; what: string }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3">
      <span className="flex flex-col">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">Short test round</span>
        <span className="text-[11px] text-[var(--color-faint)]">{what}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={short}
        onClick={() => onChange(!short)}
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${short ? "bg-[var(--color-gap)]" : "bg-[var(--color-rule)]"}`}
      >
        <span
          className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-[var(--color-surface)] shadow transition-transform ${
            short ? "translate-x-[18px]" : "translate-x-0.5"
          }`}
        />
      </button>
    </label>
  );
}
