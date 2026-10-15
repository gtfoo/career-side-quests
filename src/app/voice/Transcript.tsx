"use client";

import { useEffect, useState } from "react";
import * as local from "@/lib/store/local";

export type Caption = { role: "user" | "agent"; text: string };

/**
 * The live transcript, behind a switch that is off by default: a call is
 * closer to the real thing when you listen rather than read along. Hiding it
 * changes only the screen — what was said is still captured in this browser,
 * because the calls check notes and score answers against it.
 */
export function Transcript({ captions, agentLabel }: { captions: Caption[]; agentLabel: string }) {
  const [show, setShow] = useState(false);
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

      {show && (
        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto" aria-live="polite">
          {captions.map((c, i) => (
            <p
              key={i}
              className={`text-[13px] leading-relaxed ${c.role === "user" ? "text-[var(--color-muted)]" : ""}`}
            >
              <span className="mr-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                {c.role === "user" ? "you" : agentLabel}
              </span>
              {c.text}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
