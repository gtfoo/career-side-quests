"use client";

import { useEffect, useState } from "react";
import { useConversationClientTool, useConversationControls, useConversationStatus } from "@elevenlabs/react";
import * as local from "@/lib/store/local";
import type { ReadResult } from "../ReadScreen";
import type { Caption } from "../voice/Transcript";
import { applyEdits, checkEdit, cvOnly, locate, type CvEdit } from "@/lib/voice/cvEdit";
import { isSpokenGrounded } from "@/lib/pipeline/validate";
import { useKeeping } from "../voice/useKeeping";

/**
 * The CV work a call can do, shared by the coach walkthrough and the coach's
 * interview review: the coach proposes edits and notes what the user said,
 * plain code decides what reaches the screen, and the user keeps what they
 * choose and re-checks. Must be used inside a ConversationProvider — it
 * registers the propose_cv_edit and note_evidence client tools.
 */
export type Spoken = { id: string; quote: string; requirementId?: string; ticked: boolean };

export function useCvWork(
  read: ReadResult,
  captions: Caption[],
  onProposed?: () => void,
  /** Other things the user said that a note may quote — the interview, in the review. */
  alsoSaid = "",
) {
  const a = read.assessment;
  const cv = read.candidateText ? cvOnly(read.candidateText) : null;
  // Edits belong to the read they were made against; a new read starts clean.
  const readKey = local.readKeyOf(read);
  const [edits, setEdits] = useState<CvEdit[]>([]);
  type Spoken = { id: string; quote: string; requirementId?: string; ticked: boolean };
  const [spoken, setSpoken] = useState<Spoken[]>([]);
  const [focusEdit, setFocusEdit] = useState<string | null>(null);
  const { status } = useConversationStatus();
  const { endSession } = useConversationControls();
  useEffect(() => {
    const saved = local.load();
    if (saved?.cvEdits?.readKey === readKey) setEdits(saved.cvEdits.edits);
    if (saved?.spoken?.readKey === readKey) setSpoken(saved.spoken.items);
  }, [readKey]);

  function saveSpoken(next: Spoken[]) {
    setSpoken(next);
    local.save({ spoken: { readKey, items: next } });
  }

  // Everything the user said aloud: this call's user turns, plus the
  // interview in a review. Never the coach's words.
  const said = [...captions.filter((c) => c.role === "user").map((c) => c.text), alsoSaid].join("\n");

  // The coach notes evidence in the user's own words; plain code checks the
  // words were actually said by the user in this call — never the coach's
  // paraphrase, never something the coach said.
  useConversationClientTool(
    "note_evidence",
    (p: { quote?: string; requirement_id?: string }) => {
      const quote = String(p?.quote ?? "").trim();
      // Spoken grounding: the recogniser glues words and keeps every "um",
      // and a quote should not fail on either.
      if (!isSpokenGrounded(quote, said)) {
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
      const verdict = checkEdit(cv, original, proposed, said);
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
      setFocusEdit(edit.id);
      onProposed?.();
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
  // The coach often asks for a re-check mid-call. Leaving the page then tore
  // the call down without its onDisconnect, so the call was never saved — the
  // owner's first full review was lost that way (2026-10-17). End it first:
  // onDisconnect saves the transcript (keepalive) and the last-session note.
  async function leaveCall() {
    if (status !== "connected") return;
    try {
      await endSession();
    } catch {
      /* already ending */
    }
    await new Promise((r) => setTimeout(r, 400));
  }

  async function recheck() {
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
    await leaveCall();
    window.location.assign("/");
  }

  // Back to the CV as uploaded, and re-check it like for like. Edits still
  // under review are kept: they quote lines of the original too.
  const [versions, setVersions] = useState(0);
  useEffect(() => {
    const saved = local.load();
    setVersions(saved?.originalDocs ? (saved.cvVersions?.length ?? 0) : 0);
  }, [readKey]);
  async function restoreOriginal() {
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
    await leaveCall();
    window.location.assign("/");
  }


  function toggleSpoken(id: string) {
    saveSpoken(spoken.map((y) => (y.id === id ? { ...y, ticked: !y.ticked } : y)));
  }

  return {
    cv, edits, spoken, accepted, ticked, focusEdit, versions,
    decide, toggleSpoken, recheck, restoreOriginal,
  };
}

export type CvWork = ReturnType<typeof useCvWork>;

/** What the user said that the coach noted, to tick; and the re-check button. */
export function KeepTray({ work }: { work: CvWork }) {
  const { spoken, accepted, ticked, recheck } = work;
  const keeping = useKeeping();
  return (
    <>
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
                  onChange={() => work.toggleSpoken(x.id)}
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
              call — not as being on your CV.{" "}
              {keeping
                ? "Owner mode: the re-check that uses them is also kept on our server for your account."
                : "They stay in this browser."}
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

    </>
  );
}
