"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useConversationControls, useConversationMode } from "@elevenlabs/react";
import { cleanCaption } from "@/lib/voice/captions";
import { PAUSE_SECS, type Caption } from "@/lib/voice/timing";

/**
 * Every line of a call, timed — so a pasted transcript carries the latency
 * with it, and "it felt slow" can be checked against numbers.
 *
 * Two delays are measured for each agent reply, from the browser's side:
 *  - afterText: from the user's words arriving as text (the recogniser has
 *    decided their turn is over) to the agent's voice starting. Exact.
 *  - afterVoice: from the user's microphone last carrying speech to the
 *    agent's voice starting. What the user actually waits through; estimated
 *    from the mic level, so approximate.
 * The difference between the two is end-of-turn detection; afterText is the
 * agent's own thinking plus speech synthesis.
 *
 * For the user's answers, the same mic level gives delivery timing: how long
 * they took to start (thinkSecs) and the silences in the middle (pauses).
 * Approximate — a quiet voice or a noisy room moves them — so they feed
 * coaching ("three long pauses in that answer"), never a score.
 */
export { stamp, transcriptText, turnTiming, turnsText } from "@/lib/voice/timing";
export type { Caption } from "@/lib/voice/timing";

type Mode = { mode: string };

export function useCallLog() {
  const [captions, setCaptions] = useState<Caption[]>([]);
  const t0 = useRef<number | null>(null);
  const floorAt = useRef<number | null>(null);
  // The reply being timed: when the user's text landed, and when the agent's
  // voice started after it (null until it does).
  const userAt = useRef<number | null>(null);
  const speakAt = useRef<number | null>(null);
  const voiceAt = useRef<number | null>(null);
  // The answer in progress: when the user's voice first came after the floor
  // passed to them, and the silences since.
  const firstVoice = useRef<number | null>(null);
  const gaps = useRef<number[]>([]);
  // ElevenLabs' id for this call. Kept with owner-mode records so /admin can
  // fetch the call's evaluation; the owner's agents retain conversations, and
  // everyone else's are zero-retention, where the id leads nowhere.
  const conversation = useRef<string | null>(null);

  const now = () => (t0.current === null ? 0 : (performance.now() - t0.current) / 1000);

  // Fill in the delay on the newest agent line once both ends are known —
  // the text and the audio arrive in either order.
  const settle = useCallback(() => {
    if (userAt.current === null || speakAt.current === null) return;
    const afterText = speakAt.current - userAt.current;
    const afterVoice = voiceAt.current !== null ? speakAt.current - voiceAt.current : undefined;
    setCaptions((cs) => {
      const i = cs.length - 1;
      const last = cs[i];
      if (!last || last.role !== "agent" || last.afterText !== undefined || last.at < userAt.current!) return cs;
      const next = cs.slice();
      next[i] = { ...last, afterText, afterVoice };
      return next;
    });
  }, []);

  const handlers = {
    onConnect: ({ conversationId }: { conversationId: string }) => {
      conversation.current = conversationId;
      t0.current = performance.now();
      floorAt.current = null;
      userAt.current = speakAt.current = voiceAt.current = null;
      setCaptions([]);
    },
    onModeChange: ({ mode }: Mode) => {
      if (mode === "listening") {
        floorAt.current = now();
        firstVoice.current = null;
        gaps.current = [];
      }
      if (mode === "speaking" && userAt.current !== null && speakAt.current === null) {
        speakAt.current = now();
        settle();
      }
    },
    onMessage: (m: { message: string; role: string }) => {
      const text = cleanCaption(m.message);
      if (!text) return;
      const at = now();
      if (m.role === "user") {
        const floor = floorAt.current ?? at;
        const think = firstVoice.current !== null ? Math.max(0, firstVoice.current - floor) : undefined;
        const pauses = gaps.current.map((g) => Math.round(g * 10) / 10);
        setCaptions((c) => [...c, { role: "user", text, at, floorAt: floor, thinkSecs: think, pauses }]);
        floorAt.current = at;
        firstVoice.current = null;
        gaps.current = [];
        userAt.current = at;
        speakAt.current = null;
      } else {
        setCaptions((c) => [...c, { role: "agent", text, at }]);
        settle();
      }
    },
  };

  /** Called by <VoiceClock/> while the user's mic carries speech. */
  const heard = useCallback(() => {
    const t = now();
    if (floorAt.current !== null && firstVoice.current === null && t >= floorAt.current) firstVoice.current = t;
    else if (firstVoice.current !== null && voiceAt.current !== null && t - voiceAt.current >= PAUSE_SECS) {
      gaps.current.push(t - voiceAt.current);
    }
    voiceAt.current = t;
  }, []);

  // For handlers that run as the call ends, after the last render.
  const latest = useRef<Caption[]>([]);
  useEffect(() => {
    latest.current = captions;
  }, [captions]);

  return { captions, latest, handlers, heard, conversation };
}

/**
 * Watches the microphone level inside the call and reports when the user is
 * audibly speaking. Renders nothing. Must sit inside the ConversationProvider.
 */
export function VoiceClock({ heard }: { heard: () => void }) {
  const { getInputVolume } = useConversationControls();
  const { isSpeaking } = useConversationMode();
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      try {
        // Above room noise; only while the agent is silent, so its own voice
        // leaking into the mic does not count as the user talking.
        if (!isSpeaking && getInputVolume() > 0.08) heard();
      } catch {
        /* not connected */
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [getInputVolume, isSpeaking, heard]);
  return null;
}
