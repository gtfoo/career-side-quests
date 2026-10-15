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
import { isGrounded } from "@/lib/pipeline/validate";
import { decisiveRequirements } from "@/lib/pipeline/aggregate";
import { Orb } from "../voice/Orb";
import { VoiceConsent } from "../voice/VoiceConsent";
import { Transcript, type Caption } from "../voice/Transcript";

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
  const cv = read.candidateText ? cvOnly(read.candidateText) : null;
  // Edits belong to the read they were made against; a new read starts clean.
  const readKey = local.readKeyOf(read);
  const [edits, setEdits] = useState<CvEdit[]>([]);
  type Spoken = { id: string; quote: string; requirementId?: string; ticked: boolean };
  const [spoken, setSpoken] = useState<Spoken[]>([]);
  const [focusEdit, setFocusEdit] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const rows = useRef<Record<string, HTMLDivElement | null>>({});

  const { startSession, endSession } = useConversationControls();

  useEffect(() => {
    const saved = local.load();
    setConsented(Boolean(saved?.voiceConsentV2At));
    if (saved?.cvEdits?.readKey === readKey) setEdits(saved.cvEdits.edits);
    if (saved?.spoken?.readKey === readKey) setSpoken(saved.spoken.items);
  }, [readKey]);

  function saveSpoken(next: Spoken[]) {
    setSpoken(next);
    local.save({ spoken: { readKey, items: next } });
  }

  // The coach notes evidence in the user's own words; plain code checks the
  // words were actually said by the user in this call — never the coach's
  // paraphrase, never something the coach said.
  useConversationClientTool(
    "note_evidence",
    (p: { quote?: string; requirement_id?: string }) => {
      const quote = String(p?.quote ?? "").trim();
      const said = captions.filter((c) => c.role === "user").map((c) => c.text).join("\n");
      if (!isGrounded(quote, said)) {
        return "Not noted: those words were not found in what they said. Quote their own words exactly, a sentence or two.";
      }
      if (spoken.some((x) => x.quote.toLowerCase() === quote.toLowerCase())) {
        return "Already noted.";
      }
      const id = String(p?.requirement_id ?? "").trim().toUpperCase() || undefined;
      saveSpoken([...spoken, { id: `s${Date.now()}`, quote, requirementId: id, ticked: false }]);
      return "Noted on their screen. They tick it to keep it; ticked notes count as evidence when they re-check their fit. Mention it in a few words, not more.";
    },
  );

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

  // Re-check: accepted edits go into the CV stored in this browser, ticked
  // statements travel as evidence, and the earlier read's requirements are
  // reused so the comparison is like for like. Nothing reaches the server
  // until the read itself.
  const accepted = edits.filter((e) => e.status === "accepted");
  const ticked = spoken.filter((x) => x.ticked).map((x) => x.quote);
  function recheck() {
    const saved = local.load();
    const docs = saved?.docs ?? [];
    if (!docs.length || (!accepted.length && !ticked.length)) return;
    const nextDocs = accepted.length
      ? docs.map((d) => ({ ...d, text: applyEdits(d.text, accepted) }))
      : docs;
    const previous = Object.fromEntries(a.matches.map((m) => [m.requirementId, m.level]));
    local.save({
      docs: nextDocs,
      // The CV as uploaded is never overwritten: it is set aside the first
      // time edits are applied, and each re-check is recorded as a version.
      ...(accepted.length
        ? {
            originalDocs: saved?.originalDocs ?? docs,
            cvVersions: [
              ...(saved?.cvVersions ?? []),
              {
                at: new Date().toISOString(),
                edits: accepted.map((e) => ({ original: e.original, proposed: e.proposed })),
              },
            ],
          }
        : {}),
      // Accepted edits are now part of the CV itself; keeping them would
      // count them as pending again and re-apply nothing.
      cvEdits: { readKey, edits: edits.filter((e) => e.status !== "accepted") },
      result: undefined,
      rerun: true,
      recheck: { target: read.target, previous, spoken: ticked },
    });
    window.location.assign("/");
  }

  // Back to the CV as uploaded, and re-check it like for like. Edits still
  // under review are kept: they quote lines of the original too.
  const [versions, setVersions] = useState(0);
  useEffect(() => {
    const saved = local.load();
    setVersions(saved?.originalDocs ? (saved.cvVersions?.length ?? 0) : 0);
  }, [readKey]);
  function restoreOriginal() {
    const saved = local.load();
    if (!saved?.originalDocs) return;
    const previous = Object.fromEntries(a.matches.map((m) => [m.requirementId, m.level]));
    local.save({
      docs: saved.originalDocs,
      originalDocs: undefined,
      cvVersions: undefined,
      result: undefined,
      rerun: true,
      recheck: { target: read.target, previous, spoken: ticked },
    });
    window.location.assign("/");
  }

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
            // A re-check: the coach follows up rather than starting over.
            previous: read.previous,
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
            {!signedIn && (
              <span className="text-center text-[12px] text-[var(--color-muted)]">
                Calls are billed per minute, so you&rsquo;ll sign in first. Open
                the email link in this same browser &mdash; your read is saved here.
              </span>
            )}
          </>
        )}

        {spoken.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-[var(--color-rule)] pt-4">
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
              What you told the coach · tick what to keep
            </span>
            {spoken.map((x) => (
              <label key={x.id} className="flex cursor-pointer items-start gap-2 text-[13px] leading-snug">
                <input
                  type="checkbox"
                  checked={x.ticked}
                  onChange={() =>
                    saveSpoken(spoken.map((y) => (y.id === x.id ? { ...y, ticked: !y.ticked } : y)))
                  }
                  className="mt-0.5 h-3.5 w-3.5 accent-[var(--color-carry)]"
                />
                <span>
                  &ldquo;{x.quote}&rdquo;
                  {x.requirementId && (
                    <span className="ml-1 font-mono text-[10px] text-[var(--color-faint)]">
                      {x.requirementId}
                    </span>
                  )}
                </span>
              </label>
            ))}
            <span className="text-[11px] text-[var(--color-muted)]">
              Ticked ones count as evidence in a re-check, labelled as said in a
              call — not as being on your CV. They stay in this browser.
            </span>
          </div>
        )}

        {(accepted.length > 0 || ticked.length > 0) && (
          <button
            type="button"
            onClick={recheck}
            className="border border-[var(--color-ink)] bg-[var(--color-ink)] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85"
          >
            Re-check my fit
            <span className="ml-2 normal-case tracking-normal opacity-75">
              {[
                accepted.length ? `${accepted.length} edit${accepted.length === 1 ? "" : "s"}` : "",
                ticked.length ? `${ticked.length} statement${ticked.length === 1 ? "" : "s"}` : "",
              ]
                .filter(Boolean)
                .join(" + ")}
            </span>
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
