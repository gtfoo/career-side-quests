"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ConversationProvider, useConversationControls } from "@elevenlabs/react";
import * as local from "@/lib/store/local";
import { keep } from "@/lib/keep";
import type { ReadResult } from "../ReadScreen";
import { numberTurns } from "@/lib/pipeline/debrief";
import { Orb } from "../voice/Orb";
import { CallClock, INTERVIEW_CLOCK, INTERVIEW_SHORT_CLOCK, ShortRoundSwitch, useShortRound } from "../voice/CallClock";
import { VoiceConsent } from "../voice/VoiceConsent";
import { DataUse } from "../voice/DataUse";
import { Transcript, type Caption } from "../voice/Transcript";
import { useCallLog, VoiceClock } from "../voice/useCallLog";

/**
 * The mock interview: one hiring manager, who also covers what a recruiter
 * screen would. What it asks about is fixed before the call (interviewPlan),
 * so the debrief scores exactly the requirements that were asked.
 *
 * Every line is captured here with its time into the call. When the call
 * ends, the transcript is saved in this browser and the debrief page scores
 * it — the server sees it once, to score, and keeps nothing. Except in owner
 * mode (KEEP_DATA_FOR), where it is also kept, and the page says so.
 */

export function InterviewRoom({ signedIn, keeping = false }: { signedIn: boolean; keeping?: boolean }) {
  const [read, setRead] = useState<ReadResult | null | undefined>(undefined);
  const log = useCallLog();
  const askedIds = useRef<string[] | null>(null);
  const shortRound = useRef(false);
  const [ended, setEnded] = useState<string | null>(null);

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
        , then come back for the interview.
      </p>
    );
  }

  // A call that ends — either side hanging up — goes to the debrief.
  function finish() {
    const ids = askedIds.current;
    askedIds.current = null; // once per call
    if (!ids || !read) return;
    // A user's answer is timed from when the floor passed to them — their
    // words arrive only once they finish, so "eleven minutes in", not
    // "thirteen", for an answer that took two.
    const turns = numberTurns(
      log.latest.current.map((c) => ({
        role: c.role,
        text: c.text,
        t: c.role === "user" ? (c.floorAt ?? c.at) : c.at,
        end: c.at,
        afterText: c.afterText,
        afterVoice: c.afterVoice,
        thinkSecs: c.thinkSecs,
        pauses: c.pauses,
      })),
    );
    if (!turns.some((t) => t.role === "user")) {
      setEnded("The call ended before you said anything, so there's nothing to score.");
      return;
    }
    const endedAt = new Date().toISOString();
    const interview = { readKey: local.readKeyOf(read), askedIds: ids, turns, endedAt, short: shortRound.current };
    local.save({ interview });
    keep("interview", endedAt, {
      ...interview,
      role: read.target.title,
      company: read.target.company,
      conversationId: log.conversation.current,
    });
    window.location.assign("/debrief");
  }

  return (
    <ConversationProvider
      {...log.handlers}
      onDisconnect={() => finish()}
    >
      <VoiceClock heard={log.heard} />
      <Room
        read={read}
        captions={log.captions}
        signedIn={signedIn}
        keeping={keeping}
        ended={ended}
        onPlan={(ids, short) => {
          setEnded(null);
          askedIds.current = ids;
          shortRound.current = short;
        }}
      />
    </ConversationProvider>
  );
}

function Room({
  read,
  captions,
  signedIn,
  keeping,
  ended,
  onPlan,
}: {
  read: ReadResult;
  captions: Caption[];
  signedIn: boolean;
  keeping: boolean;
  ended: string | null;
  onPlan: (askedIds: string[], short: boolean) => void;
}) {
  const { target } = read;
  const [consented, setConsented] = useState(false);
  const [lastDebrief, setLastDebrief] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const { startSession, endSession } = useConversationControls();
  const [short, setShort] = useShortRound();

  useEffect(() => {
    const saved = local.load();
    setConsented(Boolean(saved?.voiceConsentV2At));
    setLastDebrief(saved?.interview?.readKey === local.readKeyOf(read));
  }, [read]);

  async function start() {
    setErr(null);
    setStarting(true);
    try {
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
          kind: "interview",
          short,
          read: {
            mode: read.mode,
            target: read.target,
            assessment: read.assessment,
            candidateText: read.candidateText,
          },
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) {
        setErr(data?.message ?? "Could not start the call.");
        return;
      }
      onPlan(data.plan.askedIds, short);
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
      <section className="flex flex-col gap-5">
        <div>
          <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
            {target.title}
            {target.company ? ` — ${target.company}` : ""}
          </span>
          <h1 className="font-serif text-3xl font-semibold">Mock interview</h1>
        </div>

        <div className="flex flex-col gap-3 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5 text-sm leading-relaxed">
          <p>
            A first-round call with the hiring manager, about fifteen to twenty
            minutes. They have your CV and the posting. Expect your background,
            your experience, the areas that matter most for this role, why you
            want it, and a little logistics.
          </p>
          <p>
            Answer the way you would for real. The answers that land are
            specific: the situation, what <em>you</em> did, and what came of it.
          </p>
          <p className="text-[var(--color-muted)]">
            When the call ends you get a debrief: what you said, quoted back
            with the time you said it, against what your CV shows &mdash; and
            what to practise first. Then your coach goes through it with you:
            your answers, and your CV.
          </p>
        </div>

        <ul className="flex flex-col gap-1.5 text-[13px] text-[var(--color-muted)]">
          <li>· It&rsquo;s fine to pause and think. The interviewer will wait.</li>
          <li>· Only what you say is scored, never the interviewer&rsquo;s words. Agreeing with a summary of your work is not the same as describing it.</li>
          <li>
            {keeping
              ? "· Owner mode: the transcript is kept on our server for your account, as well as in this browser. Download or delete it on your account page."
              : "· The transcript stays in this browser. The server sees it only to score it and to brief your coach, and keeps nothing."}
          </li>
        </ul>

        <DataUse keeping={keeping} />

        {lastDebrief && (
          <Link href="/debrief" className="text-sm underline">
            See the debrief of your last interview
          </Link>
        )}
      </section>

      <aside className="sticky top-6 flex flex-col gap-4 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
        <span className="font-serif text-lg font-semibold">Hiring manager</span>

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
              label="Interviewer"
              busy={starting}
              onStart={() =>
                signedIn ? void start() : window.location.assign("/signin?next=/interview")
              }
              onEnd={() => endSession()}
            />
            <CallClock {...(short ? INTERVIEW_SHORT_CLOCK : INTERVIEW_CLOCK)} />
            <ShortRoundSwitch short={short} onChange={setShort} what="One question and a reflection, ended at 7 minutes. The review after it is short too." />
            {!signedIn && (
              <span className="text-center text-[12px] text-[var(--color-muted)]">
                Calls are billed per minute, so you&rsquo;ll sign in first. Open
                the email link in this same browser &mdash; your read is saved here.
              </span>
            )}
          </>
        )}

        {(err || ended) && (
          <p className="border-l-2 border-[var(--color-block)] bg-[var(--color-block)]/8 p-3 text-sm">
            {err ?? ended}
          </p>
        )}

        <Transcript captions={captions} agentLabel="interviewer" />
      </aside>
    </div>
  );
}
