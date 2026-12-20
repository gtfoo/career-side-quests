"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ConversationProvider,
  useConversationClientTool,
  useConversationControls,
} from "@elevenlabs/react";
import * as local from "@/lib/store/local";
import { keep } from "@/lib/keep";
import type { HumanLabels } from "@/lib/evals/metrics";
import { Track, type ReadResult } from "../ReadScreen";
import { STAR_PARTS, clock, delivery, LONG_ANSWER_SECONDS, type Debrief, type Delivery, type Star, type StarPart, type ValidatedFinding } from "@/lib/pipeline/debrief";
import { CvPanel } from "../coach/CvPanel";
import { KeepTray, useCvWork } from "../coach/useCvWork";
import { rememberCoach } from "../coach/CoachRoom";
import { Orb } from "../voice/Orb";
import { CallClock, COACH_CLOCK, COACH_SHORT_CLOCK, ShortRoundSwitch, useShortRound } from "../voice/CallClock";
import { VoiceConsent } from "../voice/VoiceConsent";
import { Transcript, type Caption } from "../voice/Transcript";
import { stamp, turnsText, turnTiming, useCallLog, VoiceClock } from "../voice/useCallLog";

/**
 * The debrief: the interview scored, on the left, and the coach reviewing it
 * with you, on the right.
 *
 * Scored here rather than at the end of the call so a failed scoring can be
 * retried without redoing the interview. The transcript stays in this
 * browser; it goes to the server once to score and once to brief the coach.
 */

type Interview = NonNullable<local.StoredState["interview"]>;

export function DebriefView({ signedIn }: { signedIn: boolean }) {
  const [state, setState] = useState<{ read: ReadResult | null; interview: Interview | null } | undefined>();
  const log = useCallLog();

  useEffect(() => {
    const saved = local.load();
    const read = (saved?.result as ReadResult | undefined) ?? null;
    const interview =
      read && saved?.interview?.readKey === local.readKeyOf(read) ? saved.interview : null;
    setState({ read, interview });
  }, []);

  if (state === undefined) return null;
  if (!state.read || !state.interview) {
    return (
      <p className="py-10 text-sm">
        There&rsquo;s no interview to debrief on this device.{" "}
        <Link href={state.read ? "/interview" : "/"} className="underline">
          {state.read ? "Do a mock interview" : "Run a read first"}
        </Link>
        .
      </p>
    );
  }

  return (
    <ConversationProvider
      {...log.handlers}
      onDisconnect={() => {
        keep("call", `review|${new Date().toISOString()}`, {
          mode: "debrief",
          interviewEndedAt: state.interview!.endedAt,
          captions: log.latest.current,
          conversationId: log.conversation.current,
        });
        rememberCoach("review", log.latest.current);
      }}
    >
      <VoiceClock heard={log.heard} />
      <View read={state.read} interview={state.interview} captions={log.captions} signedIn={signedIn} />
    </ConversationProvider>
  );
}

const COMPARISON: Record<string, { word: string; note: string; tone: string }> = {
  undersold: {
    word: "Undersold",
    note: "Your CV shows more than you said. The evidence exists — say it.",
    tone: "text-[var(--color-gap)]",
  },
  unsupported: {
    word: "Not on your CV",
    note: "You said more than your CV shows. Add it, or expect to be pressed on it.",
    tone: "text-[var(--color-gap)]",
  },
  consistent: {
    word: "Consistent",
    note: "What you said matches your CV.",
    tone: "text-[var(--color-carry)]",
  },
};

const SPOKEN_WORDS = [
  "Not shown in the answer",
  "Asserted, no example",
  "Described, not specific",
  "A specific example",
];

function View({
  read,
  interview,
  captions,
  signedIn,
}: {
  read: ReadResult;
  interview: Interview;
  captions: Caption[];
  signedIn: boolean;
}) {
  const [debrief, setDebrief] = useState<Debrief | null>(null);
  const [scoring, setScoring] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  // Owner mode: the owner scores each answer themselves, which is the ground
  // truth eval 2 measures the debrief against (scripts/eval-debrief.ts).
  const [keeping, setKeeping] = useState(false);
  const [labels, setLabels] = useState<HumanLabels>({});
  useEffect(() => {
    fetch("/api/keep")
      .then((r) => r.json())
      .then((d) => setKeeping(Boolean(d?.keeping)))
      .catch(() => {});
    const saved = local.load()?.labels;
    if (saved?.endedAt === interview.endedAt) setLabels(saved.levels);
  }, [interview.endedAt]);
  function label(id: string, value: number | "nc") {
    const next = { ...labels, [id]: value };
    setLabels(next);
    local.save({ labels: { endedAt: interview.endedAt, levels: next } });
    keep("label", interview.endedAt, { levels: next, labelledAt: new Date().toISOString() });
  }
  const [starting, setStarting] = useState(false);
  const [callErr, setCallErr] = useState<string | null>(null);
  const rows = useRef<Record<string, HTMLDivElement | null>>({});
  const { startSession, endSession } = useConversationControls();
  const [short, setShort] = useShortRound();
  // The review can put a better answer on the CV: same tools, same checks,
  // same re-check as the walkthrough.
  const [tab, setTab] = useState<"debrief" | "cv">("debrief");
  // In the review a note may quote the interview itself — "you said at
  // 9:50 that wrong off-boarding fell 80-90%" is the point of reviewing it.
  const work = useCvWork(
    read,
    captions,
    () => setTab("cv"),
    interview.turns.filter((t) => t.role === "user").map((t) => t.text).join("\n"),
  );

  async function score() {
    setErr(null);
    setScoring(true);
    try {
      const res = await fetch("/api/debrief", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          target: read.target,
          matches: read.assessment.matches,
          askedIds: interview.askedIds,
          turns: interview.turns,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErr(data?.message ?? "Could not score the interview.");
        return;
      }
      setDebrief(data.debrief);
      local.save({ debrief: { endedAt: interview.endedAt, result: data.debrief } });
      keep("debrief", interview.endedAt, data.debrief);
    } catch {
      setErr("Could not reach the server. Check your connection and try again.");
    } finally {
      setScoring(false);
    }
  }

  useEffect(() => {
    const saved = local.load();
    setConsented(Boolean(saved?.voiceConsentV2At));
    if (saved?.debrief?.endedAt === interview.endedAt) setDebrief(saved.debrief.result);
    else if (signedIn) void score();
    // Scores once per interview; score() is stable enough for that.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interview.endedAt, signedIn]);

  useConversationClientTool("focus_requirement", (p: { requirement_id?: string }) => {
    const id = String(p?.requirement_id ?? "").trim().toUpperCase();
    if (debrief?.findings.some((f) => f.requirementId === id)) {
      setTab("debrief");
      setFocused(id);
    }
  });
  useEffect(() => {
    if (focused && tab === "debrief") rows.current[focused]?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focused, tab]);

  async function startReview() {
    if (!debrief) return;
    setCallErr(null);
    setStarting(true);
    try {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        setCallErr(
          "The microphone is blocked. Allow microphone access for this site in your browser's address bar, then try again.",
        );
        return;
      }
      const res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "debrief",
          read: {
            mode: read.mode,
            target: read.target,
            assessment: read.assessment,
            candidateText: read.candidateText,
          },
          debrief,
          turns: interview.turns,
          short,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setCallErr(data?.message ?? "Could not start the call.");
        return;
      }
      startSession({
        conversationToken: data.conversationToken,
        connectionType: "webrtc",
        dynamicVariables: data.dynamicVariables,
      });
    } finally {
      setStarting(false);
    }
  }

  function forget() {
    local.save({ interview: undefined, debrief: undefined });
    window.location.assign("/interview");
  }

  const practise = debrief?.practise ?? [];
  const findings = debrief
    ? [...debrief.findings].sort((x, y) => {
        const ix = practise.indexOf(x.requirementId);
        const iy = practise.indexOf(y.requirementId);
        return (ix === -1 ? 9 : ix) - (iy === -1 ? 9 : iy);
      })
    : [];
  const minutes = Math.max(1, Math.round((interview.turns.at(-1)?.t ?? 0) / 60));

  return (
    <div className="grid grid-cols-[1fr_380px] items-start gap-6">
      <section className="flex flex-col gap-5">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
            {read.target.title}
            {read.target.company ? ` — ${read.target.company}` : ""} · {minutes} min interview
          </span>
          <h1 className="font-serif text-3xl font-semibold">Interview debrief</h1>
        </div>

        {!signedIn && !debrief && (
          <p className="text-sm">
            <Link href="/signin?next=/debrief" className="underline">
              Sign in
            </Link>{" "}
            to score your interview.
          </p>
        )}
        {scoring && <p className="text-sm text-[var(--color-muted)]">Scoring what you said&hellip;</p>}
        {err && (
          <p className="border-l-2 border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">
            {err}{" "}
            <button type="button" onClick={() => void score()} className="underline">
              Try again
            </button>
          </p>
        )}

        {work.cv && (
          <div role="tablist" className="flex gap-1">
            {(
              [
                ["debrief", "Debrief"],
                ["cv", `Your CV${work.edits.some((e) => e.status === "proposed") ? " · edit to review" : ""}`],
              ] as Array<["debrief" | "cv", string]>
            ).map(([k, label]) => (
              <button
                key={k}
                role="tab"
                aria-selected={tab === k}
                type="button"
                onClick={() => setTab(k)}
                className={`border-b-2 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider ${
                  tab === k
                    ? "border-[var(--color-ink)] text-[var(--color-ink)]"
                    : "border-transparent text-[var(--color-faint)] hover:text-[var(--color-ink)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {tab === "cv" && work.cv ? (
          <CvPanel
            cv={work.cv}
            edits={work.edits}
            focusId={work.focusEdit}
            onAccept={(id) => work.decide(id, "accepted")}
            onReject={(id) => work.decide(id, "rejected")}
            onRerun={work.recheck}
            versions={work.versions}
            onRestore={work.restoreOriginal}
          />
        ) : debrief && (
          <>
            <p className="text-sm leading-relaxed text-[var(--color-muted)]">
              Only your own words count, quoted exactly with the time you said
              them. Each answer is compared with what your CV already shows.
              Practise the first {practise.length === 1 ? "one" : practise.length} before the real thing.
            </p>
            <div className="border border-[var(--color-rule)] bg-[var(--color-surface)]">
              {findings.map((f) => (
                <FindingRow
                  key={f.requirementId}
                  f={f}
                  practiseRank={practise.indexOf(f.requirementId)}
                  on={focused === f.requirementId}
                  mine={keeping ? labels[f.requirementId] ?? null : undefined}
                  onMine={(v) => label(f.requirementId, v)}
                  setRef={(el) => {
                    rows.current[f.requirementId] = el;
                  }}
                />
              ))}
            </div>
            {/* Older debriefs predate the counts; they come from the transcript alone. */}
            <DeliveryPanel d={debrief.delivery ?? delivery(interview.turns)} />
          </>
        )}

        <details className="text-sm">
          <summary className="cursor-pointer font-mono text-[11px] uppercase tracking-wider text-[var(--color-faint)]">
            The interview transcript
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            <CopyButton text={() => turnsText(interview.turns, "interviewer")} />
            {interview.turns.map((t) => (
              <p key={t.id} className={`text-[13px] leading-relaxed ${t.role === "user" ? "" : "text-[var(--color-muted)]"}`}>
                <span className="font-mono text-[10px] text-[var(--color-faint)]">
                  [{stamp(t.t)}] {t.role === "user" ? "you" : "interviewer"}
                  {turnTiming(t)}
                </span>{" "}
                {t.text}
              </p>
            ))}
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          <Link href="/interview" className="underline">
            Practise again
          </Link>
          <button type="button" onClick={forget} className="text-[var(--color-muted)] underline">
            Delete this interview from this browser
          </button>
        </div>
      </section>

      <aside className="sticky top-6 flex flex-col gap-4 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
        <span className="font-serif text-lg font-semibold">Review with your coach</span>
        <span className="text-[13px] text-[var(--color-muted)]">
          Your coach has the debrief and the transcript. You&rsquo;ll go through
          what to practise and try those answers again, out loud.
        </span>
        {!consented ? (
          <VoiceConsent
            onAccept={() => {
              local.save({ voiceConsentV2At: new Date().toISOString() });
              setConsented(true);
            }}
          />
        ) : (
          <Orb
            label="Coach"
            busy={starting}
            disabled={!debrief}
            onStart={() =>
              signedIn ? void startReview() : window.location.assign("/signin?next=/debrief")
            }
            onEnd={() => endSession()}
          />
        )}
        {consented && <CallClock {...(short ? COACH_SHORT_CLOCK : COACH_CLOCK)} />}
        {consented && (
          <ShortRoundSwitch short={short} onChange={setShort} what="The CV and the one question, ended at 10 minutes." />
        )}
        <KeepTray work={work} />

        {callErr && (
          <p className="border-l-2 border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">{callErr}</p>
        )}
        <Transcript captions={captions} agentLabel="coach" />
      </aside>
    </div>
  );
}

const STAR_LABEL: Record<StarPart, string> = {
  situation: "Situation",
  task: "Task",
  action: "Action",
  result: "Result",
  reflection: "Reflection",
};

/**
 * The example's STAR-R shape: which parts were said, in the candidate's own
 * (checked) words, and which were missing. Open it to see the words.
 */
function StarRow({ star }: { star: Star }) {
  const missing = STAR_PARTS.filter((p) => !star[p]);
  return (
    <details className="text-[13px]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-1.5">
        <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">STAR-R</span>
        {STAR_PARTS.map((p) => (
          <span
            key={p}
            title={star[p] ?? "Not in your answer"}
            className={`border px-1.5 py-0.5 font-mono text-[10px] ${
              star[p]
                ? "border-[var(--color-carry)] text-[var(--color-carry)]"
                : "border-dashed border-[var(--color-rule)] text-[var(--color-faint)]"
            }`}
          >
            {STAR_LABEL[p]}
          </span>
        ))}
        <span className="text-[12px] text-[var(--color-muted)]">
          {missing.length ? `missing: ${missing.map((p) => STAR_LABEL[p].toLowerCase()).join(", ")}` : "every part there"}
        </span>
      </summary>
      <dl className="mt-2 grid grid-cols-[90px_1fr] gap-x-3 gap-y-1 border-l-2 border-[var(--color-rule)] pl-3">
        {STAR_PARTS.map((p) => (
          <div key={p} className="contents">
            <dt className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">{STAR_LABEL[p]}</dt>
            <dd className={star[p] ? "" : "text-[var(--color-faint)]"}>
              {star[p] ? <>&ldquo;{star[p]}&rdquo;</> : p === "reflection" ? "Not said — what did you learn, or what would you do differently?" : "Not said"}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );
}

function FindingRow({
  f,
  practiseRank,
  on,
  mine,
  onMine,
  setRef,
}: {
  f: ValidatedFinding;
  practiseRank: number;
  on: boolean;
  /** Owner mode only (undefined hides it): the owner's own score, or null if not yet given. */
  mine?: number | "nc" | null;
  onMine: (v: number | "nc") => void;
  setRef: (el: HTMLDivElement | null) => void;
}) {
  const cmp = f.comparison ? COMPARISON[f.comparison] : null;
  return (
    <div
      ref={setRef}
      className={`flex flex-col gap-2 border-b border-[var(--color-rule)]/60 p-4 transition-colors last:border-b-0 ${
        on ? "bg-[var(--color-carry)]/10 outline outline-2 outline-[var(--color-carry)]" : ""
      }`}
    >
      <div className="grid grid-cols-[1fr_110px_150px] items-center gap-3">
        <span className="text-sm">
          {f.requirement}
          {practiseRank >= 0 && (
            <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-gap)]">
              practise {practiseRank === 0 ? "first" : `#${practiseRank + 1}`}
            </span>
          )}
        </span>
        {f.covered ? <Track level={f.spokenLevel} /> : <span />}
        <span className="text-right font-mono text-[11px] text-[var(--color-muted)]">
          {f.covered ? SPOKEN_WORDS[f.spokenLevel] : "Not reached"}
        </span>
      </div>

      {f.quote && (
        <q className="block border-l-2 border-[var(--color-rule)] pl-3 text-sm">
          {f.quote}
          {f.t !== null && (
            <span className="ml-2 font-mono text-[10px] not-italic text-[var(--color-faint)]">{clock(f.t)}</span>
          )}
        </q>
      )}
      {f.star && <StarRow star={f.star} />}
      {cmp && (
        <p className="text-[13px]">
          <span className={`mr-2 font-mono text-[10px] uppercase tracking-wider ${cmp.tone}`}>{cmp.word}</span>
          {cmp.note}
          {f.comparison !== "unsupported" && f.cvQuote && (
            <span className="text-[var(--color-muted)]">
              {" "}
              {f.cvQuoteSaid ? "You told the coach (not on your CV yet)" : "Your CV"}: &ldquo;{f.cvQuote}&rdquo;
            </span>
          )}
        </p>
      )}
      {f.covered && f.spokenLevel < 3 && f.missing && (
        <p className="text-[13px] text-[var(--color-muted)]">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
            A stronger answer{" "}
          </span>
          {f.missing}
        </p>
      )}
      {!f.covered && (
        <p className="text-[13px] text-[var(--color-muted)]">
          The interview didn&rsquo;t get to this. Have an example ready anyway.
        </p>
      )}
      {mine !== undefined && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-dashed border-[var(--color-rule)] pt-2">
          <span className="mr-1 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
            Your score (eval)
          </span>
          {([0, 1, 2, 3, "nc"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onMine(v)}
              title={v === "nc" ? "The interview didn't reach this" : SPOKEN_WORDS[v]}
              className={`border px-2 py-0.5 font-mono text-[10px] ${
                mine === v
                  ? "border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-paper)]"
                  : "border-[var(--color-rule)] text-[var(--color-muted)] hover:border-[var(--color-ink)]"
              }`}
            >
              {v === "nc" ? "not reached" : v}
            </button>
          ))}
          {mine !== null && mine !== (f.covered ? f.spokenLevel : "nc") && (
            <span className="font-mono text-[10px] text-[var(--color-gap)]">differs from the debrief</span>
          )}
        </div>
      )}
    </div>
  );
}

/** How it was said: counted in code, so "too many ums?" has an answer. */
function DeliveryPanel({ d }: { d: Delivery }) {
  if (!d.answers.length) return null;
  const longest = [...d.answers].sort((x, y) => (y.seconds ?? 0) - (x.seconds ?? 0))[0]!;
  return (
    <div className="flex flex-col gap-3 border border-[var(--color-rule)] bg-[var(--color-surface)] p-4">
      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
        How you said it · counted, not judged
      </span>
      <div className="grid grid-cols-5 gap-4">
        <Stat value={`${d.fillersPer100}`} label="fillers per 100 words" note="um, uh — under 3 reads as practised" warn={d.fillersPer100 >= 3} />
        <Stat value={`${d.phrasesPer100}`} label="filler phrases per 100 words" note={'"you know", "I\'ll say", "basically"'} warn={d.phrasesPer100 >= 2} />
        <Stat value={`${d.restarts}`} label="restarts" note="a word cut off or said twice" warn={d.restarts >= 10} />
        <Stat
          value={`${d.longPauses}`}
          label="long pauses mid-answer"
          note={d.medianThink !== null ? `3s+ silences · median ${d.medianThink.toFixed(1)}s to start (fine)` : "3s+ silences · from the mic, approximate"}
          warn={d.longPauses >= 3}
        />
        <Stat
          value={longest.seconds !== null ? `${Math.floor(longest.seconds / 60)}:${String(Math.round(longest.seconds % 60)).padStart(2, "0")}` : "—"}
          label="longest answer"
          note={`at ${clock(longest.t)} · 60–90s is the usual target`}
          warn={(longest.seconds ?? 0) > LONG_ANSWER_SECONDS}
        />
      </div>
      <div className="flex flex-col gap-1">
        {d.answers.map((a) => (
          <div key={a.turnId} className="grid grid-cols-[48px_1fr_auto] items-center gap-3 font-mono text-[11px] text-[var(--color-muted)]">
            <span>{clock(a.t)}</span>
            <span className="h-1.5 bg-[var(--color-rule)]">
              <span
                className={`block h-full ${(a.seconds ?? 0) > LONG_ANSWER_SECONDS ? "bg-[var(--color-gap)]" : "bg-[var(--color-carry)]"}`}
                style={{ width: `${Math.min(100, ((a.seconds ?? 0) / 240) * 100)}%` }}
              />
            </span>
            <span>
              {a.seconds !== null ? `${Math.round(a.seconds)}s · ` : ""}
              {a.fillers} fillers · {a.phrases} phrases · {a.restarts} restarts
              {a.longPauses ? ` · ${a.longPauses} long pause${a.longPauses === 1 ? "" : "s"}` : ""}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ value, label, note, warn }: { value: string; label: string; note: string; warn: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className={`font-serif text-2xl font-semibold ${warn ? "text-[var(--color-gap)]" : ""}`}>{value}</span>
      <span className="text-[12px]">{label}</span>
      <span className="text-[11px] text-[var(--color-faint)]">{note}</span>
    </div>
  );
}

function CopyButton({ text }: { text: () => string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text());
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          setCopied(false);
        }
      }}
      className="self-start font-mono text-[10px] uppercase tracking-wider text-[var(--color-muted)] underline hover:text-[var(--color-ink)]"
    >
      {copied ? "Copied" : "Copy transcript with timings"}
    </button>
  );
}
