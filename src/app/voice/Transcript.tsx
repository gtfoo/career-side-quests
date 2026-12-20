"use client";

import { useEffect, useState } from "react";
import * as local from "@/lib/store/local";

import { stamp, transcriptText, type Caption } from "./useCallLog";

export type { Caption };

/**
 * The live transcript, behind a switch that is off by default: a call is
 * closer to the real thing when you listen rather than read along. Hiding it
 * changes only the screen — what was said is still captured in this browser,
 * because the calls check notes and score answers against it.
 */
export function Transcript({ captions, agentLabel }: { captions: Caption[]; agentLabel: string }) {
  const [show, setShow] = useState(false);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(transcriptText(captions, agentLabel));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  useEffect(() => setShow(Boolean(local.load()?.showTranscript)), []);

  return (
    <>
      <label className="flex cursor-pointer items-center justify-between gap-3 border-t border-[var(--color-rule)] pt-4">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
          Show transcript
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={show}
          onClick={() => {
            const next = !show;
            setShow(next);
            local.save({ showTranscript: next });
          }}
          className={`relative h-5 w-9 rounded-full transition-colors ${
            show ? "bg-[var(--color-carry)]" : "bg-[var(--color-rule)]"
          }`}
        >
          <span
            className={`absolute left-0 top-0.5 h-4 w-4 rounded-full bg-[var(--color-surface)] shadow transition-transform ${
              show ? "translate-x-[18px]" : "translate-x-0.5"
            }`}
          />
        </button>
      </label>

      {captions.length > 0 && (
        <button
          type="button"
          onClick={() => void copy()}
          title="Copies every line with its time and how long each reply took"
          className="self-start font-mono text-[10px] uppercase tracking-wider text-[var(--color-muted)] underline hover:text-[var(--color-ink)]"
        >
          {copied ? "Copied" : "Copy transcript with timings"}
        </button>
      )}

      {show && (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto" aria-live="polite">
          {captions.map((c, i) => (
            <p
              key={i}
              className={`text-[13px] leading-relaxed ${c.role === "user" ? "text-[var(--color-muted)]" : ""}`}
            >
              {/* Real spaces between the parts, so a copied selection keeps them. */}
              <span className="font-mono text-[10px] text-[var(--color-faint)]">
                [{stamp(c.at)}] {c.role === "user" ? "you" : agentLabel}
                {c.afterText !== undefined && ` · ${c.afterText.toFixed(1)}s`}
                {c.afterVoice !== undefined && ` (~${c.afterVoice.toFixed(1)}s after you stopped)`}
              </span>{" "}
              {c.text}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
