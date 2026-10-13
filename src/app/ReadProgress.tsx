"use client";

import { useEffect, useState } from "react";
import type { JobTarget, RequirementMatch } from "@/lib/schema";
import type { ReadMode } from "@/lib/pipeline/assess";
import { Track } from "./ReadScreen";

/**
 * A read as it arrives. Requirements appear as soon as the posting is read,
 * and each one fills in with its level the moment it is scored — so the wait
 * is spent reading, not watching a spinner.
 *
 * Nothing here is final: the verdict and percentage are arithmetic over ALL
 * levels and only exist once the last one lands, so they are not shown early.
 * A running percentage would swing as rows arrive and invite reading meaning
 * into the swing.
 */
export function ReadProgress({
  mode,
  startedAt,
  target,
  matches,
}: {
  mode: ReadMode;
  startedAt: number;
  target: JobTarget | null;
  matches: RequirementMatch[];
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));

  const scored = target?.requirements.filter((r) => r.kind !== "eligibility") ?? [];
  const byId = new Map(matches.map((m) => [m.requirementId, m]));
  const done = scored.filter((r) => byId.has(r.id)).length;

  const status = !target
    ? "Reading the posting…"
    : done < scored.length
      ? `Checking your CV against each requirement · ${done} of ${scored.length}`
      : "Adding it up…";

  return (
    <div className="flex flex-col gap-8" aria-live="polite">
      <header className="flex flex-col gap-2">
        <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
          {target
            ? `${target.title}${target.company ? ` — ${target.company}` : ""}`
            : mode === "quick"
              ? "Quick read"
              : "Detailed read"}
        </span>
        <h1 className="font-serif text-3xl font-semibold">Reading your position</h1>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-[var(--color-muted)]">
          <span>{status}</span>
          <span className="tabular-nums text-[var(--color-faint)]">{seconds}s</span>
        </div>
      </header>

      <div className="border border-[var(--color-rule)] bg-[var(--color-surface)]">
        {!target &&
          [0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="grid grid-cols-[40px_1fr_110px_58px] items-center gap-3 border-b border-[var(--color-rule)]/60 p-4 last:border-b-0"
            >
              <span className="h-3 w-6 animate-pulse bg-[var(--color-sunken)]" />
              <span className="h-3 w-2/3 animate-pulse bg-[var(--color-sunken)]" />
              <span />
              <span />
            </div>
          ))}
        {scored.map((r) => {
          const m = byId.get(r.id);
          return (
            <div
              key={r.id}
              className="border-b border-[var(--color-rule)]/60 last:border-b-0"
            >
              <div className="grid grid-cols-[40px_1fr_110px_58px] items-center gap-3 p-4">
                <span className="font-mono text-[11px] text-[var(--color-faint)]">
                  {r.id}
                </span>
                <span className="text-sm">
                  {r.text}
                  {r.mustHave && (
                    <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                      required
                    </span>
                  )}
                </span>
                {m ? (
                  <>
                    <Track level={m.level} />
                    <span className="text-right font-mono text-[11px] text-[var(--color-muted)]">
                      <b>{m.level}</b>/3
                    </span>
                  </>
                ) : (
                  <>
                    <span className="h-[7px] animate-pulse bg-[var(--color-sunken)]" />
                    <span className="text-right font-mono text-[10px] text-[var(--color-faint)]">
                      …
                    </span>
                  </>
                )}
              </div>
              {m && (
                <p className="max-w-[64ch] px-4 pb-4 pl-[68px] text-[13px] text-[var(--color-muted)]">
                  {m.reasoning}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <p className="font-mono text-[11px] text-[var(--color-faint)]">
        {mode === "quick"
          ? "Quick read: every requirement in one pass. Each quote is still checked against your CV before it is shown."
          : "Detailed read: each requirement scored separately on the strongest model. This takes several minutes."}
      </p>
    </div>
  );
}
