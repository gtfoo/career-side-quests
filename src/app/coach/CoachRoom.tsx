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
import { Track, type ReadResult } from "../ReadScreen";
import { CvPanel } from "./CvPanel";
import { KeepTray, useCvWork } from "./useCvWork";
import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import type { LastSession } from "@/lib/voice/brief";
import { Orb } from "../voice/Orb";
import { CallClock, COACH_CLOCK } from "../voice/CallClock";
import { VoiceConsent } from "../voice/VoiceConsent";
import { Transcript, type Caption } from "../voice/Transcript";
import { useCallLog, VoiceClock } from "../voice/useCallLog";

/**
 * The coach walkthrough: the read on the left, the call on the right.
 *
 * As the coach starts on a requirement it calls `focus_requirement`, and the
 * matching row scrolls into view and lights up — the screen follows the
 * conversation instead of the user hunting for what is being discussed.
 *
 * The read comes from this browser, where it already lives. The captions are
 * kept here too and nowhere else.
 */

export function CoachRoom({ signedIn }: { signedIn: boolean }) {
  const [read, setRead] = useState<ReadResult | null | undefined>(undefined);
  const log = useCallLog();

  useEffect(() => {
    setRead((local.load()?.result as ReadResult | undefined) ?? null);
  }, []);

  if (read === undefined) return null;
  if (!read) {
    return (
      <p className="py-10 text-sm">
        There&rsquo;s no read on this device yet.{" "}
        <Link href="/" className="underline">
          Run one first
        </Link>
        , then come back to talk it through.
      </p>
    );
  }

  return (
    <ConversationProvider
      {...log.handlers}
      onDisconnect={() => {
        keep("call", `coach|${new Date().toISOString()}`, {
          mode: read.previous ? "followup" : "walkthrough",
          readKey: local.readKeyOf(read),
          captions: log.latest.current,
          conversationId: log.conversation.current,
        });
        rememberCoach("walkthrough", log.latest.current);
      }}
    >
      <VoiceClock heard={log.heard} />
      <Room read={read} captions={log.captions} signedIn={signedIn} />
    </ConversationProvider>
  );
}

function Room({
  read,
  captions,
  signedIn,
}: {
  read: ReadResult;
  captions: Caption[];
  signedIn: boolean;
}) {
  const { target, assessment: a } = read;
  const byId = new Map(a.matches.map((m) => [m.requirementId, m]));
  // The two the read screen leads with come first here too, marked, so the
  // call, the page and the coach's brief all start from the same two.
  const decisiveIds = decisiveRequirements(target, a.matches).slice(0, 2);
  const reqs = target.requirements
    .filter((r) => r.kind !== "eligibility")
    .sort((x, y) => {
      const ix = decisiveIds.indexOf(x.id);
      const iy = decisiveIds.indexOf(y.id);
      return (ix === -1 ? 9 : ix) - (iy === -1 ? 9 : iy);
    });
  const [focused, setFocused] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const [tab, setTab] = useState<"reqs" | "cv">("reqs");
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const rows = useRef<Record<string, HTMLDivElement | null>>({});
  const { startSession, endSession } = useConversationControls();
  const work = useCvWork(read, captions, () => setTab("cv"));
  const { cv, edits, focusEdit, versions, decide, recheck, restoreOriginal } = work;

  useEffect(() => {
    setConsented(Boolean(local.load()?.voiceConsentV2At));
  }, []);

  // The screen follows the conversation. Unknown ids are ignored rather than
  // reported back: the agent is told not to mention the tool, and a stray id
  // should not derail the call.
  useConversationClientTool("focus_requirement", (p: { requirement_id?: string }) => {
    const id = String(p?.requirement_id ?? "").trim().toUpperCase();
    if (!reqs.some((r) => r.id === id)) return;
    setTab("reqs");
    setFocused(id);
  });

  // Scroll after render, so it also works when the CV tab was showing and the
  // requirement rows are only just mounting.
  useEffect(() => {
    if (focused && tab === "reqs") {
      rows.current[focused]?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [focused, tab]);

  async function start() {
    setErr(null);
    setStarting(true);
    try {
      // Ask for the microphone first, so a blocked mic is explained here
      // instead of failing somewhere inside the SDK.
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      } catch {
        setErr(
          "The microphone is blocked. Allow microphone access for this site in your browser's address bar, then try again.",
        );
        return;
      }
      const res = await fetch("/api/voice/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          kind: "coach",
          read: {
            mode: read.mode,
            target: read.target,
            assessment: read.assessment,
            candidateText: read.candidateText,
            // A re-check: the coach follows up rather than starting over,
            // and is told what the session before it covered.
            previous: read.previous,
            lastSession: read.previous ? lastSession(read) : undefined,
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErr(data?.message ?? "Could not start the call.");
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

  return (
    <div className="grid grid-cols-[1fr_380px] items-start gap-6">
      {/* ------------------------------------------------------- the read */}
      <section className="flex flex-col gap-3">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
            {target.title}
            {target.company ? ` — ${target.company}` : ""}
          </span>
          <h1 className="font-serif text-3xl font-semibold">Talk it through</h1>
        </div>
        <div role="tablist" className="flex gap-1">
          {(
            [
              ["reqs", "Requirements"],
              ...(cv ? [["cv", `Your CV${edits.filter((e) => e.status === "proposed").length ? " · edit to review" : ""}`]] : []),
            ] as Array<["reqs" | "cv", string]>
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
        {tab === "cv" && cv ? (
          <CvPanel
            cv={cv}
            edits={edits}
            focusId={focusEdit}
            onAccept={(id) => decide(id, "accepted")}
            onReject={(id) => decide(id, "rejected")}
            onRerun={recheck}
            versions={versions}
            onRestore={restoreOriginal}
          />
        ) : (
        <div className="border border-[var(--color-rule)] bg-[var(--color-surface)]">
          {reqs.map((r) => {
            const m = byId.get(r.id);
            const on = focused === r.id;
            return (
              <div
                key={r.id}
                ref={(el) => {
                  rows.current[r.id] = el;
                }}
                className={`border-b border-[var(--color-rule)]/60 p-4 transition-colors last:border-b-0 ${
                  on ? "bg-[var(--color-carry)]/10 outline outline-2 outline-[var(--color-carry)]" : ""
                }`}
              >
                <div className="grid grid-cols-[40px_1fr_110px_40px] items-center gap-3">
                  <span className="font-mono text-[11px] text-[var(--color-faint)]">{r.id}</span>
                  <span className="text-sm">
                    {r.text}
                    {decisiveIds.includes(r.id) && (
                      <span className="ml-2 font-mono text-[10px] uppercase tracking-wider text-[var(--color-gap)]">
                        decides it
                      </span>
                    )}
                  </span>
                  <Track level={m?.level ?? 0} />
                  <span className="text-right font-mono text-[11px]">
                    <b>{m?.level ?? 0}</b>/3
                  </span>
                </div>
                {on && m && (
                  <div className="mt-3 flex flex-col gap-2 pl-[52px]">
                    {m.supporting.slice(0, 2).map((s, i) => (
                      <q key={i} className="block border-l-2 border-[var(--color-rule)] pl-3 text-sm">
                        {s.quote}
                      </q>
                    ))}
                    {m.counter.slice(0, 1).map((c, i) => (
                      <span key={i} className="block border-l-2 border-[var(--color-gap)] pl-3 text-sm text-[var(--color-muted)]">
                        {c.observation}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        )}
      </section>

      {/* ------------------------------------------------------- the call */}
      <aside className="sticky top-6 flex flex-col gap-4 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
        <span className="font-serif text-lg font-semibold">Coach</span>

        {!consented ? (
          <VoiceConsent
            onAccept={() => {
              local.save({ voiceConsentV2At: new Date().toISOString() });
              setConsented(true);
            }}
          />
        ) : (
          <>
            <Orb
              label="Coach"
              busy={starting}
              // Calls are billed per minute, so they need an account. Signed
              // out, the same button goes to sign-in and comes straight back;
              // the read stays in this browser throughout.
              onStart={() =>
                signedIn ? void start() : window.location.assign("/signin?next=/coach")
              }
              onEnd={() => endSession()}
            />
            <CallClock {...COACH_CLOCK} />
            {!signedIn && (
              <span className="text-center text-[12px] text-[var(--color-muted)]">
                Calls are billed per minute, so you&rsquo;ll sign in first. Open
                the email link in this same browser &mdash; your read is saved here.
              </span>
            )}
          </>
        )}

        <KeepTray work={work} />

        {err && (
          <p className="border-l-2 border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">
            {err}
            {/sign in/i.test(err) && (
              <>
                {" "}
                <Link href="/signin" className="underline">
                  Sign in
                </Link>
              </>
            )}
          </p>
        )}

        {/* The next step is always one click away, not something to find. */}
        <div className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-4">
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
            Next step
          </span>
          <Link
            href="/interview"
            className={`px-4 py-2 text-center font-mono text-[11px] uppercase tracking-wider ${
              read.previous
                ? "border border-[var(--color-ink)] bg-[var(--color-ink)] text-[var(--color-paper)] hover:opacity-85"
                : "border border-[var(--color-ink)] hover:bg-[var(--color-ink)]/5"
            }`}
          >
            Practise the interview
          </Link>
          <span className="text-[12px] text-[var(--color-muted)]">
            A mock call with the hiring manager, then a debrief of what you said.
          </span>
        </div>

        <Transcript captions={captions} agentLabel="coach" />
      </aside>
    </div>
  );
}

/**
 * The coach's closing lines, kept on this device so the call after a
 * re-check can pick up where this one left off. A call that never got past
 * the opening is not a session worth remembering.
 */
export function rememberCoach(kind: "review" | "walkthrough", captions: Caption[]) {
  const coach = captions.filter((c) => c.role === "agent").map((c) => c.text);
  if (coach.length < 3) return;
  local.save({ lastCoach: { kind, endedAt: new Date().toISOString(), closing: coach.slice(-3) } });
}

/** What the session before a re-check covered, from what this browser holds. */
function lastSession(read: ReadResult): LastSession | undefined {
  const saved = local.load();
  const last = saved?.lastCoach;
  if (!last) return undefined;
  const review = last.kind === "review";
  return {
    kind: last.kind,
    closing: last.closing,
    edits: saved?.cvVersions?.at(-1)?.edits ?? [],
    ticked: read.spoken ?? [],
    debrief: review ? saved?.debrief?.result : undefined,
  };
}
