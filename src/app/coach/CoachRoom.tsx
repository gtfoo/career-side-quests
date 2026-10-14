"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ConversationProvider,
  useConversationClientTool,
  useConversationControls,
} from "@elevenlabs/react";
import * as local from "@/lib/store/local";
import { Track, type ReadResult } from "../ReadScreen";
import { cleanCaption } from "@/lib/voice/captions";
import { applyEdits, checkEdit, cvOnly, locate, type CvEdit } from "@/lib/voice/cvEdit";
import { CvPanel } from "./CvPanel";
import { Orb } from "../voice/Orb";
import { VoiceConsent } from "../voice/VoiceConsent";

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

type Caption = { role: "user" | "agent"; text: string };

export function CoachRoom({ signedIn }: { signedIn: boolean }) {
  const [read, setRead] = useState<ReadResult | null | undefined>(undefined);
  const [captions, setCaptions] = useState<Caption[]>([]);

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
      onMessage={(m) => {
        const text = cleanCaption(m.message);
        if (!text) return;
        setCaptions((c) => [...c, { role: m.role === "user" ? "user" : "agent", text }]);
      }}
    >
      <Room read={read} captions={captions} signedIn={signedIn} />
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
  const reqs = target.requirements.filter((r) => r.kind !== "eligibility");
  const [focused, setFocused] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const [tab, setTab] = useState<"reqs" | "cv">("reqs");
  const cv = read.candidateText ? cvOnly(read.candidateText) : null;
  // Edits belong to the read they were made against; a new read starts clean.
  const readKey = `${read.capturedAt}|${read.target.title}`;
  const [edits, setEdits] = useState<CvEdit[]>([]);
  const [focusEdit, setFocusEdit] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const rows = useRef<Record<string, HTMLDivElement | null>>({});
  const captionsEnd = useRef<HTMLDivElement | null>(null);

  const { startSession, endSession } = useConversationControls();

  useEffect(() => {
    const saved = local.load();
    setConsented(Boolean(saved?.voiceConsentV2At));
    if (saved?.cvEdits?.readKey === readKey) setEdits(saved.cvEdits.edits);
  }, [readKey]);

  function saveEdits(next: CvEdit[]) {
    setEdits(next);
    local.save({ cvEdits: { readKey, edits: next } });
  }

  // The coach proposes; plain code decides whether it is shown. The reply is
  // what the coach hears back, so a refusal says exactly what to fix.
  useConversationClientTool(
    "propose_cv_edit",
    (p: { original?: string; proposed?: string; requirement_id?: string }) => {
      if (!cv) return "Not shown: the CV text is not available for this read.";
      const original = String(p?.original ?? "");
      const proposed = String(p?.proposed ?? "");
      const verdict = checkEdit(cv, original, proposed);
      if (!verdict.ok) return `Not shown. ${verdict.reason}`;
      const edit: CvEdit = {
        id: `e${Date.now()}`,
        original,
        proposed: proposed.trim(),
        requirementId: p?.requirement_id,
        status: "proposed",
      };
      // A new proposal for the same line replaces one still under review.
      const at = locate(cv, original);
      const kept = edits.filter(
        (e) => !(e.status === "proposed" && JSON.stringify(locate(cv, e.original)) === JSON.stringify(at)),
      );
      saveEdits([...kept, edit]);
      setTab("cv");
      setFocusEdit(edit.id);
      return "Shown on their screen in place, with accept and reject buttons. Read the new line out and ask whether it says what they did.";
    },
  );

  function decide(id: string, status: "accepted" | "rejected") {
    saveEdits(edits.map((e) => (e.id === id ? { ...e, status } : e)));
  }

  // Put the accepted edits into the CV the read is run on, and run it again.
  // The documents live in this browser, so this is a local rewrite plus a
  // hand-off to the start screen — nothing goes to the server until the read.
  function rerun() {
    const saved = local.load();
    const docs = saved?.docs ?? [];
    const accepted = edits.filter((e) => e.status === "accepted");
    if (!docs.length || !accepted.length) return;
    const nextDocs = docs.map((d) => ({ ...d, text: applyEdits(d.text, accepted) }));
    local.save({ docs: nextDocs, result: undefined, rerun: true });
    window.location.assign("/");
  }
  useEffect(() => {
    captionsEnd.current?.scrollIntoView({ block: "nearest" });
  }, [captions.length]);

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
            onRerun={rerun}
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
                  <span className="text-sm">{r.text}</span>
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
            {!signedIn && (
              <span className="text-center text-[12px] text-[var(--color-muted)]">
                Calls are billed per minute, so you&rsquo;ll sign in first. Open
                the email link in this same browser &mdash; your read is saved here.
              </span>
            )}
          </>
        )}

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

        <div className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto" aria-live="polite">
          {captions.map((c, i) => (
            <p
              key={i}
              className={`text-[13px] leading-relaxed ${
                c.role === "user" ? "text-[var(--color-muted)]" : ""
              }`}
            >
              <span className="mr-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                {c.role === "user" ? "you" : "coach"}
              </span>
              {c.text}
            </p>
          ))}
          <div ref={captionsEnd} />
        </div>
      </aside>
    </div>
  );
}
