"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type {
  Assessment,
  CandidateProfile,
  Gap,
  JobTarget,
  ProjectBrief,
  Requirement,
} from "@/lib/schema";
import * as local from "@/lib/store/local";
import { PRODUCT } from "@/config/product";
import { readFilename } from "@/lib/filename";
import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import { interviewPlan } from "@/lib/voice/brief";
import { QuestCard } from "./QuestCard";
import { usePrintable } from "./usePrintable";

/**
 * The read.
 *
 * The headline is a WORD, not a number. The percentage is real but demoted to a
 * split bar, because "84%" invites arguing with the number while "Stretch, one
 * gap short" invites doing something about it — and at a long distance a bare
 * percentage is just discouraging.
 *
 * Every level opens to show what it was based on, including the evidence that
 * cut against it. Showing the app's own doubts is what makes a low score
 * credible rather than insulting.
 */

export type ReadResult = {
  /** Absent on reads saved before quick mode existed; those were detailed. */
  mode?: "quick" | "detailed";
  target: JobTarget;
  assessment: Assessment;
  models: Record<string, string>;
  flags: { stage: string; problem: string }[];
  fidelity: string;
  capturedAt: string;
  /** Carried through so a side quest can be generated from the same evidence. */
  profile?: CandidateProfile;
  candidateText?: string;
  jdText?: string;
  /** On a re-check: each requirement's level before it, to show what moved. */
  previous?: Record<string, number>;
  /** On a re-check: the call statements the user ticked, scored as evidence. */
  spoken?: string[];
};

/**
 * A level in words. The read is a conversation-starter now, not a report
 * card, and "1/3" invites arguing with the number where "claimed, not shown"
 * says what to do about it.
 */
const LEVEL_WORDS = [
  "Not showing yet",
  "Claimed, not shown",
  "Partly there",
  "Clearly evidenced",
];

/** Where a quote came from, in words. */
function sourceLabel(atomId: string): string {
  if (atomId === "CALL") return "you said this in a coach call — it is not on your CV yet";
  if (atomId === "CV") return "your CV";
  return `your material · ${atomId}`;
}

const VERDICT_COPY: Record<string, { word: string; sub: string; tone: string }> = {
  lock: {
    word: "Lock",
    sub: "you meet the bar as stated",
    tone: "text-[var(--color-carry)]",
  },
  stretch: {
    word: "Stretch",
    sub: "not a lock, not a long shot",
    tone: "text-[var(--color-gap)]",
  },
  long_shot: {
    word: "Long shot",
    sub: "direct application is unlikely to land",
    tone: "text-[var(--color-block)]",
  },
};

const DISTANCE_COPY: Record<string, string> = {
  D0: "same job, same field",
  D1: "same job, new field",
  D2: "new job, same field",
  D3: "new job, new field",
  D4: "new field and new function",
};

const GAP_COPY: Record<string, { label: string; tone: string }> = {
  rewrite: { label: "Quick win", tone: "border-[var(--color-rule)]" },
  read: { label: "Read", tone: "border-[var(--color-rule)]" },
  drill: { label: "Drill", tone: "border-[var(--color-rule)]" },
  project: {
    label: "Build it",
    tone: "border-[var(--color-gap)] text-[var(--color-gap)]",
  },
  cannot_shortcut: {
    label: "Can't shortcut",
    tone: "border-[var(--color-block)] text-[var(--color-block)]",
  },
};

export function Track({ level }: { level: number }) {
  return (
    <span className="grid grid-cols-3 gap-[3px]" aria-label={`${level} of 3`}>
      {[0, 1, 2].map((i) => (
        <i
          key={i}
          className={`block h-[7px] ${
            i < level
              ? "bg-[var(--color-carry)]"
              : "border border-[var(--color-gap)] bg-[repeating-linear-gradient(135deg,var(--color-gap)_0_2px,transparent_2px_5px)]"
          }`}
        />
      ))}
    </span>
  );
}

export function ReadScreen({
  result,
  onReset,
  onForget,
  onRunDetailed,
  keeping = false,
}: {
  result: ReadResult;
  /** Owner mode: the read is kept on the server, so the page must not say otherwise. */
  keeping?: boolean;
  onReset: () => void;
  /** Wipe everything held on this device, not just this read. */
  onForget?: () => void;
  /** Offered on a quick read when the inputs are still on hand. */
  onRunDetailed?: () => void;
}) {
  const { target, assessment: a } = result;
  const verdict = VERDICT_COPY[a.verdict]!;
  const byId = new Map(target.requirements.map((r) => [r.id, r]));

  const [briefs, setBriefs] = useState<Record<string, ProjectBrief>>({});
  const [building, setBuilding] = useState<string | null>(null);
  const [questErr, setQuestErr] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(
    () => new Set(local.load()?.progress ?? []),
  );

  // Voice is offered only when the server says every check passes — including
  // the privacy gate — so the button never leads to a call that cannot start.
  const [voiceOn, setVoiceOn] = useState(false);
  useEffect(() => {
    fetch("/api/voice/status")
      .then((r) => r.json())
      .then((d) => setVoiceOn(Boolean(d?.on)))
      .catch(() => {});
  }, []);

  const print = usePrintable(
    readFilename(PRODUCT.name, target.title, target.company),
  );

  function toggleMilestone(id: string) {
    setDone((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      // Persisted immediately: ticking a box is the one bit of state a user
      // creates over days rather than minutes.
      local.save({ progress: [...next] });
      return next;
    });
  }

  /** Generated on demand — most gaps are never opened, and this is the most
   *  expensive stage in the pipeline. */
  async function buildQuest(gap: Gap) {
    setBuilding(gap.requirementId);
    setQuestErr(null);
    try {
      const res = await fetch("/api/quest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          gap,
          target,
          profile: result.profile,
          matches: a.matches,
          candidateText: result.candidateText,
          jdText: result.jdText,
        }),
      });
      const data = await res.json();
      if (data.ok) setBriefs((b) => ({ ...b, [gap.requirementId]: data.brief }));
      else setQuestErr(data.message);
    } catch {
      setQuestErr("Could not build that quest. Try again.");
    } finally {
      setBuilding(null);
    }
  }

  // Deliberately capped. An honest list of twelve is the same as no list —
  // people cannot act on twelve things, and pretending otherwise is how these
  // tools become demoralising rather than useful.
  // The two that move the outcome most, by the same measure the coach uses.
  const decisive = decisiveRequirements(target, a.matches).slice(0, 2);

  const shown = a.gaps.slice(0, 6);
  const hidden = a.gaps.length - shown.length;

  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-6">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
              {target.title}
              {target.company ? ` — ${target.company}` : ""}
            </span>
            <h1 className="font-serif text-3xl font-semibold">Your read</h1>
            {result.mode === "quick" && (
              <span className="font-mono text-[11px] text-[var(--color-muted)]">
                Quick read &mdash; one pass, so levels can run a little generous.
                {onRunDetailed && (
                  <>
                    {" "}
                    <button
                      type="button"
                      onClick={onRunDetailed}
                      className="underline decoration-dotted underline-offset-2 hover:text-[var(--color-ink)]"
                    >
                      Run the detailed read
                    </button>{" "}
                    for the reference version.
                  </>
                )}
              </span>
            )}
          </div>
          {/* Named for the destination, not the mechanism. It opens the print
              dialog, where "Save as PDF" is the default destination on every
              desktop browser — calling it "Print" would read as paper. */}
          <button
            type="button"
            onClick={print}
            title="Opens your browser's print dialog — choose 'Save as PDF' as the destination. Every scored row is expanded first, so the file carries the full evidence."
            className="mt-1 shrink-0 border border-[var(--color-rule)] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider hover:border-[var(--color-ink)]"
          >
            Save as PDF
          </button>
        </div>
        {/* The headline in one line; the detail is in the full read below. */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className={`font-serif text-2xl font-semibold ${verdict.tone}`}>{verdict.word}</span>
            <span className="text-sm text-[var(--color-muted)]">
              {a.matches.filter((m) => m.level >= 3).length} of {a.matches.length} requirements already evidenced ·{" "}
              {a.carriesOver}% of the bar carries over
            </span>
          </p>
          {/* The one action, above the fold. The panel below says what it is. */}
          {voiceOn && (
            <Link
              href={a.verdict === "long_shot" && !result.previous ? "/coach" : "/interview"}
              className="border border-[var(--color-ink)] bg-[var(--color-ink)] px-5 py-2.5 font-mono text-[12px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85"
            >
              {a.verdict === "long_shot" && !result.previous ? "Work on your CV first →" : "Practise the interview →"}
            </Link>
          )}
        </div>
        {a.eligibility.note && !a.eligibility.clear && (
          <p className="border-l-[3px] border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">
            <span className="mr-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-block)]">Eligibility · blocked</span>
            {a.eligibility.note}
          </p>
        )}
      </header>

      {/* --------------------------------------------------- what decides it */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-2xl font-semibold">What decides this application</h2>
          <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
            {decisive.length
              ? "Of everything the posting asks for, these move your chances most. Start here."
              : "Nothing decisive is missing: every requirement is clearly evidenced."}
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {decisive.map((id, i) => {
            const req = byId.get(id);
            const m = a.matches.find((x) => x.requirementId === id);
            const g = a.gaps.find((x) => x.requirementId === id);
            const level = m?.level ?? 0;
            const before = result.previous?.[id];
            return (
              <div
                key={id}
                className="flex flex-col gap-3 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                    {i + 1} · {req?.mustHave ? "required" : "preferred"}
                  </span>
                  {g && (
                    <span className={`border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${GAP_COPY[g.kind]!.tone}`}>
                      {GAP_COPY[g.kind]!.label}
                    </span>
                  )}
                </div>
                <span className="font-serif text-lg leading-snug">{req?.text ?? id}</span>
                <span className="flex items-center gap-3">
                  <Track level={level} />
                  <span className="font-mono text-[11px] text-[var(--color-gap)]">
                    {LEVEL_WORDS[level]}
                    {before !== undefined && before !== level && (
                      <span className="ml-2 text-[var(--color-carry)]">
                        moved from &ldquo;{LEVEL_WORDS[before]}&rdquo;
                      </span>
                    )}
                  </span>
                </span>
                {m?.reasoning && (
                  <p className="text-sm text-[var(--color-muted)]">{m.reasoning}</p>
                )}
              </div>
            );
          })}
        </div>
        {result.previous && (
          <p className="font-mono text-[11px] text-[var(--color-faint)]">
            Re-checked against the same requirements as your last read
            {result.spoken?.length
              ? `, with ${result.spoken.length} thing${result.spoken.length === 1 ? "" : "s"} you said in a coach call`
              : ""}
            .
          </p>
        )}
      </section>

      {/* ---------------------------------------------------- the next step */}
      {voiceOn && (
        <NextStep
          result={result}
          decisive={decisive}
          longShot={a.verdict === "long_shot" && !result.previous}
        />
      )}

      {/* -------------------------------------------------- the full read */}
      {/* Collapsed by default (owner, 2026-10-17): the full scorecard right
          after a read was too much at once, and the next step is the
          interview. Save as PDF opens every <details> first, so the file
          still carries all of it. */}
      <details className="group border-t border-[var(--color-rule)] pt-6">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4">
          <span className="flex flex-col gap-1">
            <span className="font-serif text-2xl font-semibold">The full read</span>
            <span className="text-sm text-[var(--color-muted)]">
              The verdict in detail, every requirement with its evidence and pushback, and what to do about each gap.
            </span>
          </span>
          <span className="shrink-0 font-mono text-[11px] uppercase tracking-wider text-[var(--color-faint)] group-open:hidden">Show ▾</span>
          <span className="hidden shrink-0 font-mono text-[11px] uppercase tracking-wider text-[var(--color-faint)] group-open:inline">Hide ▴</span>
        </summary>
        <div className="mt-8 flex flex-col gap-10">


      {/* ------------------------------------------------------- the verdict */}
      <section className="grid grid-cols-[300px_1fr] items-start gap-9">
        <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-[5px]">
              {(["D0", "D1", "D2", "D3", "D4"] as const).map((d) => (
                <i
                  key={d}
                  className={`block w-[26px] ${
                    d === a.distance
                      ? "h-[9px] bg-[var(--color-ink)]"
                      : "h-[5px] bg-[var(--color-rule)]"
                  }`}
                />
              ))}
            </span>
            <span className="font-mono text-xs text-[var(--color-muted)]">
              Distance <b className="text-[var(--color-ink)]">{a.distance}</b> —{" "}
              {DISTANCE_COPY[a.distance]}
            </span>
          </div>
          <div>
            <div className={`font-serif text-5xl font-semibold ${verdict.tone}`}>
              {verdict.word}
            </div>
            <div className="font-mono text-xs text-[var(--color-muted)]">
              {verdict.sub}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex h-3 border border-[var(--color-rule)]">
              <i
                className="block bg-[var(--color-carry)]"
                style={{ width: `${a.carriesOver}%` }}
              />
              <i
                className="block bg-[repeating-linear-gradient(135deg,var(--color-gap)_0_2px,transparent_2px_6px)]"
                style={{ width: `${100 - a.carriesOver}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[11px] tabular-nums">
              <span className="text-[var(--color-carry)]">
                {a.carriesOver}% carries over
              </span>
              <span className="text-[var(--color-gap)]">
                {100 - a.carriesOver}% to close
              </span>
            </div>
          </div>

          {a.eligibility.note && (
            <div
              className={`border-l-[3px] p-3 ${
                a.eligibility.clear
                  ? "border-[var(--color-carry)] bg-[var(--color-carry)]/8"
                  : "border-[var(--color-block)] bg-[var(--color-block)]/8"
              }`}
            >
              <span
                className={`font-mono text-[10px] uppercase tracking-wider ${
                  a.eligibility.clear
                    ? "text-[var(--color-carry)]"
                    : "text-[var(--color-block)]"
                }`}
              >
                Eligibility · {a.eligibility.clear ? "clear" : "blocked"}
              </span>
              <p className="mt-1 text-sm">{a.eligibility.note}</p>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <p className="max-w-[60ch] font-serif text-xl leading-snug">
            {a.matches.filter((m) => m.level >= 3).length} of {a.matches.length}{" "}
            requirements are already evidenced.
          </p>
          <p className="max-w-[60ch] text-[var(--color-muted)]">
            {(() => {
              const movable = a.gaps.filter(
                (g) => g.kind !== "cannot_shortcut",
              ).length;
              const wording = a.gaps.filter((g) => g.kind === "rewrite").length;
              const stuck = a.gaps.filter(
                (g) => g.kind === "cannot_shortcut",
              ).length;
              if (!a.gaps.length) return "Nothing here needs closing.";
              const parts = [
                `${movable} of the rest ${movable === 1 ? "can" : "can"} be moved`,
              ];
              if (wording)
                parts.push(
                  `${wording} of those ${wording === 1 ? "is" : "are"} wording rather than capability`,
                );
              if (stuck)
                parts.push(
                  `${stuck} ${stuck === 1 ? "cannot" : "cannot"} be shortcut`,
                );
              return parts.join(", and ") + ".";
            })()}
          </p>
        </div>
      </section>

      {/* -------------------------------------------------------- the rubric */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-2xl font-semibold">Every requirement</h2>
          <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
            Pulled from the posting itself. Open a row to see what the score was
            based on — and where the evidence pushes back.
          </p>
        </div>

        <div className="border border-[var(--color-rule)] bg-[var(--color-surface)]">
          {[...a.matches]
            .sort((x, y) => x.level - y.level)
            .map((m) => {
              const req: Requirement | undefined = byId.get(m.requirementId);
              return (
                <details
                  key={m.requirementId}
                  className="border-b border-[var(--color-rule)]/60 last:border-b-0"
                  open={m.level <= 1}
                >
                  <summary className="grid cursor-pointer list-none grid-cols-[40px_1fr_110px_58px] items-center gap-3 p-4 hover:bg-[var(--color-sunken)]">
                    <span className="font-mono text-[11px] text-[var(--color-faint)]">
                      {m.requirementId}
                    </span>
                    <span className="text-sm">
                      {req?.text ?? m.requirementId}
                      {req?.mustHave && (
                        <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                          required
                        </span>
                      )}
                    </span>
                    <Track level={m.level} />
                    <span
                      className={`text-right font-mono text-[11px] ${
                        m.level >= 3
                          ? "text-[var(--color-muted)]"
                          : "text-[var(--color-gap)]"
                      }`}
                    >
                      <b>{m.level}</b>/3
                    </span>
                  </summary>

                  <div className="flex flex-col gap-3 px-4 pb-5 pl-[68px]">
                    {m.supporting.map((s, i) => (
                      <div
                        key={i}
                        className="border-l-2 border-[var(--color-rule)] pl-3.5"
                      >
                        <q className="block text-sm">{s.quote}</q>
                        <span className="mt-1 block font-mono text-[11px] text-[var(--color-faint)]">
                          {sourceLabel(s.atomId)}
                        </span>
                      </div>
                    ))}
                    {m.counter.map((c, i) => (
                      <div
                        key={i}
                        className="border-l-2 border-[var(--color-gap)] pl-3.5"
                      >
                        <q className="block text-sm text-[var(--color-muted)]">
                          {c.observation}
                        </q>
                        <span className="mt-1 block font-mono text-[11px] text-[var(--color-gap)]">
                          pushback
                        </span>
                      </div>
                    ))}
                    <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
                      {m.reasoning}
                    </p>
                  </div>
                </details>
              );
            })}
        </div>
      </section>

      {/* ------------------------------------------------------ the gap list */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-2xl font-semibold">What to do</h2>
          <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
            Ranked by what actually moves the needle. Not every gap deserves a
            project — most don&rsquo;t.
          </p>
        </div>

        <div className="flex flex-col border border-[var(--color-rule)] bg-[var(--color-surface)]">
          {shown.map((g) => {
            const style = GAP_COPY[g.kind]!;
            return (
              <div
                key={g.requirementId}
                className="grid grid-cols-[1fr_120px_70px] items-center gap-4 border-b border-[var(--color-rule)]/60 p-4 last:border-b-0"
              >
                <span className="text-sm">
                  {g.what}
                  <small className="mt-0.5 block text-[13px] text-[var(--color-muted)]">
                    {g.why}
                  </small>
                </span>
                <span
                  className={`justify-self-start border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider ${style.tone}`}
                >
                  {style.label}
                </span>
                <span className="text-right font-mono text-xs text-[var(--color-muted)]">
                  {g.effortHours === null
                    ? "—"
                    : g.effortHours < 1
                      ? `${g.effortHours * 60} min`
                      : `~${g.effortHours} h`}
                </span>

                {/* Only project-shaped gaps get a build. A rewrite is ten
                    minutes of editing, and a gap that cannot be shortcut must
                    not be handed a weekend that will not fix it. */}
                {g.kind === "project" && !briefs[g.requirementId] && !result.profile && (
                  <div className="col-span-3 -mt-1 font-mono text-[11px] text-[var(--color-faint)]">
                    Side quests build on the evidence profile, which only the
                    detailed read extracts.
                  </div>
                )}
                {g.kind === "project" && !briefs[g.requirementId] && result.profile && (
                  <div className="col-span-3 -mt-1">
                    <button
                      type="button"
                      onClick={() => buildQuest(g)}
                      disabled={building !== null}
                      className="border border-[var(--color-gap)] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--color-gap)] hover:bg-[var(--color-gap)]/10 disabled:opacity-40"
                    >
                      {building === g.requirementId
                        ? "Designing the build…"
                        : "Turn this into a side quest"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {questErr && (
            <div className="border-t border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">
              {questErr}
            </div>
          )}
          {hidden > 0 && (
            <div className="border-t border-[var(--color-rule)] bg-[var(--color-sunken)] p-3 font-mono text-[11px] text-[var(--color-faint)]">
              + {hidden} more, hidden on purpose — they don&rsquo;t change the
              outcome
            </div>
          )}
        </div>
      </section>

        </div>
      </details>

      {/* ----------------------------------------------------- the quests */}
      {Object.keys(briefs).length > 0 && (
        <section className="flex flex-col gap-4">
          <div className="flex flex-col gap-1">
            <h2 className="font-serif text-2xl font-semibold">Your side quests</h2>
            <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
              Built on what you already have, so it reads as iteration rather
              than a weekend exercise.
            </p>
          </div>
          <div className="flex flex-col gap-6">
            {Object.entries(briefs).map(([id, brief]) => (
              <QuestCard
                key={id}
                brief={brief}
                done={done}
                onToggle={toggleMilestone}
              />
            ))}
          </div>
        </section>
      )}

      {/* ------------------------------------------------------- provenance */}
      <footer className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-5 font-mono text-[11px] leading-relaxed text-[var(--color-faint)]">
        <span>
          Scored against a snapshot taken{" "}
          {new Date(result.capturedAt).toLocaleString()} · fidelity:{" "}
          {result.fidelity}. Postings get pulled; this read does not.
        </span>
        <span>
          Models: {Object.entries(result.models).map(([k, v]) => `${k}=${v}`).join(" · ")}
        </span>
        {result.flags.length > 0 && (
          <span className="text-[var(--color-gap)]">
            {result.flags.length} claim(s) could not be traced to a source and
            are flagged rather than hidden.
          </span>
        )}
        <span>
          {keeping
            ? "Owner mode: this read, with your CV, is kept on our server for your account as well as in this browser. Download or delete it on your account page."
            : "This read is saved in your browser on this device. It is not on our server, and closing the tab will not lose it — clearing your browser data will."}
        </span>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onReset}
            className="self-start border border-[var(--color-rule)] px-3 py-1.5 uppercase tracking-wider text-[var(--color-ink)] hover:border-[var(--color-ink)]"
          >
            Start over
          </button>
          {onForget && (
            <button
              type="button"
              onClick={onForget}
              className="self-start border border-[var(--color-rule)] px-3 py-1.5 uppercase tracking-wider text-[var(--color-ink)] hover:border-[var(--color-block)] hover:text-[var(--color-block)]"
            >
              Delete everything on this device
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}

/**
 * The read's one call to action: the mock interview, with what the interview
 * page used to explain only after you clicked through. The requirements
 * listed are the interview plan's own (interviewPlan), so this says exactly
 * what the hiring manager will dig into. On a long shot the CV leads instead:
 * there the CV is what to fix, and an interview is practice at hearing no.
 */
function NextStep({
  result,
  decisive,
  longShot,
}: {
  result: ReadResult;
  decisive: string[];
  longShot: boolean;
}) {
  const byId = new Map(result.target.requirements.map((r) => [r.id, r]));
  const asked = interviewPlan(result).askedIds;
  const primary = "border border-[var(--color-ink)] bg-[var(--color-ink)] px-5 py-2.5 font-mono text-[12px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85";
  const secondary = "font-mono text-[11px] uppercase tracking-wider text-[var(--color-muted)] underline decoration-dotted underline-offset-4 hover:text-[var(--color-ink)]";
  return (
    <section className="flex flex-col gap-5 border-2 border-[var(--color-ink)] bg-[var(--color-surface)] p-6">
      <div className="flex flex-col gap-1">
        <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">Your next step</span>
        <h2 className="font-serif text-2xl font-semibold">
          {longShot ? "Fix the CV first, then practise the interview" : result.previous ? "Your CV is updated. Now say it out loud." : "Practise the interview"}
        </h2>
        <p className="max-w-[64ch] text-sm text-[var(--color-muted)]">
          A first-round call with Sarah, an AI hiring manager, about fifteen to twenty minutes. She has your CV and this posting, and she won&rsquo;t give feedback until it&rsquo;s over.
        </p>
      </div>

      {asked.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">She&rsquo;ll dig into</span>
          <ul className="flex flex-col gap-1.5 text-sm">
            {asked.map((id) => (
              <li key={id} className="flex items-baseline gap-2">
                <span className="text-[var(--color-faint)]">·</span>
                <span>
                  {byId.get(id)?.text ?? id}
                  {decisive.includes(id) && (
                    <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-gap)]">decides it</span>
                  )}
                </span>
              </li>
            ))}
            <li className="flex items-baseline gap-2 text-[var(--color-muted)]">
              <span className="text-[var(--color-faint)]">·</span>
              <span>plus your background, why this role, and a little logistics</span>
            </li>
          </ul>
        </div>
      )}

      <p className="max-w-[64ch] text-sm">
        Answers that land are specific: the situation, what <em>you</em> did, the result &mdash; and what you learned.
        Afterwards you get a debrief quoting your own words, then your coach goes through your answers and your CV with you.
      </p>

      <div className="flex flex-wrap items-center gap-5">
        {longShot ? (
          <>
            <Link href="/coach" className={primary}>Work on your CV with a coach</Link>
            <Link href="/interview" className={secondary}>Practise the interview anyway</Link>
          </>
        ) : (
          <>
            <Link href="/interview" className={primary}>Practise the interview →</Link>
            <Link href="/coach" className={secondary}>{result.previous ? "Back to the coach" : "Or work on your CV first"}</Link>
          </>
        )}
      </div>
    </section>
  );
}
