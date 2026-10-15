"use client";

import { useEffect, useRef } from "react";
import {
  useConversationControls,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";

/**
 * The call, as something alive rather than a status word.
 *
 * A soft gradient sphere that drifts on its own and swells with whoever is
 * talking: the agent's output volume while it speaks, the microphone while it
 * listens. Volume is read every frame and written straight to CSS variables,
 * so the animation never goes through React state — a re-render per frame
 * would be the expensive way to move a circle.
 *
 * The call button sits on the orb's lower edge, the way people already know
 * from ElevenLabs' own widget.
 */
export function Orb({
  onStart,
  onEnd,
  busy,
  disabled,
  label,
}: {
  onStart: () => void;
  onEnd: () => void;
  busy?: boolean;
  disabled?: boolean;
  /** Who the orb is, for screen readers ("Coach", "Recruiter"). */
  label: string;
}) {
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();
  const { getInputVolume, getOutputVolume } = useConversationControls();
  const orb = useRef<HTMLDivElement | null>(null);
  const live = status === "connected";

  useEffect(() => {
    let raf = 0;
    let level = 0;
    const tick = () => {
      let target = 0;
      if (live) {
        try {
          target = isSpeaking ? getOutputVolume() : getInputVolume() * 0.8;
        } catch {
          target = 0;
        }
      }
      // Ease toward the target so the orb breathes rather than flickers.
      level += (Math.min(1, target * 1.6) - level) * 0.18;
      orb.current?.style.setProperty("--level", level.toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [live, isSpeaking, getInputVolume, getOutputVolume]);

  const connecting = status === "connecting" || busy;
  const state = !live
    ? connecting
      ? "Connecting…"
      : "Tap to start"
    : isSpeaking
      ? `${label} is speaking`
      : "Listening";

  return (
    <div className="flex flex-col items-center gap-5 py-2">
      <div className="relative">
        <div
          ref={orb}
          aria-hidden
          data-live={live ? "1" : "0"}
          data-speaking={live && isSpeaking ? "1" : "0"}
          className="orb"
        >
          <span className="orb-blob orb-a" />
          <span className="orb-blob orb-b" />
          <span className="orb-blob orb-c" />
          <span className="orb-swirl" />
          <span className="orb-grain" />
          <span className="orb-sheen" />
          <span className="orb-rim" />
        </div>
        <button
          type="button"
          onClick={live ? onEnd : onStart}
          disabled={disabled || connecting}
          aria-label={live ? `End the call with the ${label.toLowerCase()}` : `Start the call with the ${label.toLowerCase()}`}
          className={`absolute bottom-[-22px] left-1/2 flex h-12 w-12 -translate-x-1/2 items-center justify-center rounded-full border-4 border-[var(--color-surface)] shadow-md transition-transform hover:scale-105 disabled:opacity-50 ${
            // Icon colour from the theme, not white: in dark mode the idle
            // button is light, and a white glyph on it disappeared.
            live
              ? "bg-[var(--color-block)] text-[var(--color-paper)]"
              : "bg-[var(--color-ink)] text-[var(--color-paper)]"
          }`}
        >
          {/* Phone glyph; rotated and red while live, so the same button reads as hang up. */}
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="currentColor"
            className={live ? "rotate-[135deg] transition-transform" : "transition-transform"}
            aria-hidden
          >
            <path d="M6.6 10.8a15.5 15.5 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z" />
          </svg>
        </button>
      </div>
      <span
        className="mt-4 font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]"
        aria-live="polite"
      >
        {state}
      </span>
    </div>
  );
}
