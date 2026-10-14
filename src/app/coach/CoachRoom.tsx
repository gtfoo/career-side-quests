"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ConversationProvider,
  useConversationClientTool,
  useConversationControls,
  useConversationMode,
  useConversationStatus,
} from "@elevenlabs/react";
import * as local from "@/lib/store/local";
import { Track, type ReadResult } from "../ReadScreen";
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
      onMessage={(m) =>
        setCaptions((c) => [...c, { role: m.role === "user" ? "user" : "agent", text: m.message }])
      }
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
  const [focused, setFocused] = useState<string | null>(null);
  const [consented, setConsented] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const rows = useRef<Record<string, HTMLDivElement | null>>({});
  const captionsEnd = useRef<HTMLDivElement | null>(null);

  const { startSession, endSession } = useConversationControls();
  const { status } = useConversationStatus();
  const { isSpeaking } = useConversationMode();

  useEffect(() => {
    setConsented(Boolean(local.load()?.voiceConsentAt));
  }, []);
  useEffect(() => {
    captionsEnd.current?.scrollIntoView({ block: "nearest" });
  }, [captions.length]);

  // The screen follows the conversation. Unknown ids are ignored rather than
  // reported back: the agent is told not to mention the tool, and a stray id
  // should not derail the call.
  useConversationClientTool("focus_requirement", (p: { requirement_id?: string }) => {
    const id = String(p?.requirement_id ?? "").trim().toUpperCase();
    if (!rows.current[id]) return;
    setFocused(id);
    rows.current[id]?.scrollIntoView({ behavior: "smooth", block: "center" });
  });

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
          read: { mode: read.mode, target: read.target, assessment: read.assessment },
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

  const live = status === "connected" || status === "connecting";
  const byId = new Map(a.matches.map((m) => [m.requirementId, m]));
  const reqs = target.requirements.filter((r) => r.kind !== "eligibility");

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
      </section>

      {/* ------------------------------------------------------- the call */}
      <aside className="sticky top-6 flex flex-col gap-4 border border-[var(--color-rule)] bg-[var(--color-surface)] p-5">
        <div className="flex items-center justify-between">
          <span className="font-serif text-lg font-semibold">Coach</span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
            {status === "connected" ? (isSpeaking ? "speaking" : "listening") : status}
          </span>
        </div>

        {!consented ? (
          <VoiceConsent
            onAccept={() => {
              local.save({ voiceConsentAt: new Date().toISOString() });
              setConsented(true);
            }}
          />
        ) : !signedIn ? (
          // Calls are billed per minute, so they need an account. Say so before
          // the click rather than after a failed one. The read stays in this
          // browser across sign-in, so nothing is lost on the way back.
          <div className="flex flex-col gap-2">
            <Link
              href="/signin?next=/coach"
              className="border border-[var(--color-ink)] bg-[var(--color-ink)] px-4 py-2 text-center font-mono text-[11px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85"
            >
              Sign in to start
            </Link>
            <span className="text-[12px] text-[var(--color-muted)]">
              Calls are billed per minute, so they need an account. Open the
              email link in this same browser — your read is saved here.
            </span>
          </div>
        ) : live ? (
          <button
            type="button"
            onClick={() => endSession()}
            className="border border-[var(--color-block)] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-[var(--color-block)] hover:bg-[var(--color-block)]/10"
          >
            End call
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void start()}
            disabled={starting}
            className="border border-[var(--color-ink)] bg-[var(--color-ink)] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85 disabled:opacity-40"
          >
            {starting ? "Connecting…" : captions.length ? "Talk again" : "Start the walkthrough"}
          </button>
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
