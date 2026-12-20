"use client";

import { useEffect, useRef, useState } from "react";
import { applyEdits, locate, toMarkdown, type CvEdit } from "@/lib/voice/cvEdit";

/**
 * The CV, live. Edits the coach proposes appear in place — the old line struck
 * through, the new one beside it — so the user sees exactly what would change
 * and where, and decides. Nothing here is generated: the text is the CV the
 * read was scored against, and every edit passed checkEdit() before it got
 * here.
 */
export function CvPanel({
  cv,
  edits,
  focusId,
  onAccept,
  onReject,
  onRerun,
  versions,
  onRestore,
}: {
  cv: string;
  edits: CvEdit[];
  focusId: string | null;
  onAccept: (id: string) => void;
  onReject: (id: string) => void;
  onRerun: () => void;
  /** Re-checks that applied edits since the CV was uploaded; 0 when it is the original. */
  versions: number;
  onRestore: () => void;
}) {
  const marks = useRef<Record<string, HTMLSpanElement | null>>({});
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (focusId) marks.current[focusId]?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [focusId, edits.length]);

  // Lay the live edits over the CV as non-overlapping segments, in order.
  const live = edits
    .filter((e) => e.status !== "rejected")
    .map((e) => ({ e, at: locate(cv, e.original) }))
    .filter((x): x is { e: CvEdit; at: { start: number; end: number } } => x.at !== null)
    .sort((a, b) => a.at.start - b.at.start);
  const parts: Array<{ text: string } | { edit: CvEdit; text: string }> = [];
  let pos = 0;
  for (const { e, at } of live) {
    if (at.start < pos) continue; // overlaps an earlier edit; that one wins
    parts.push({ text: cv.slice(pos, at.start) });
    parts.push({ edit: e, text: cv.slice(at.start, at.end) });
    pos = at.end;
  }
  parts.push({ text: cv.slice(pos) });

  // A proposal renders as its own block, so the bullet glyph that introduced
  // the line would be left orphaned above it, and the line break after it
  // would add a blank line below. Trim both around blocks under review.
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]!;
    if (!("edit" in p) || p.edit.status !== "proposed") continue;
    const before = parts[i - 1];
    const after = parts[i + 1];
    if (before && !("edit" in before)) before.text = before.text.replace(/[•▪●◦*-][ \t]*$/, "");
    if (after && !("edit" in after)) after.text = after.text.replace(/^[ \t]*\n/, "");
  }

  const accepted = edits.filter((e) => e.status === "accepted").length;
  const pending = edits.filter((e) => e.status === "proposed").length;

  async function copy() {
    try {
      await navigator.clipboard.writeText(toMarkdown(applyEdits(cv, edits)));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex flex-col border border-[var(--color-rule)] bg-[var(--color-surface)]">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--color-rule)] p-3">
        <span className="mr-auto font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
          {versions ? `Version ${versions + 1} · ` : "Original · "}
          {accepted} accepted{pending ? ` · ${pending} to review` : ""}
        </span>
        {versions > 0 && (
          <button
            type="button"
            onClick={onRestore}
            title="Go back to the CV you uploaded and re-check against the same requirements"
            className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-muted)] underline hover:text-[var(--color-ink)]"
          >
            Restore original
          </button>
        )}
        <button
          type="button"
          onClick={() => void copy()}
          className="border border-[var(--color-rule)] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider hover:border-[var(--color-ink)]"
        >
          {copied ? "Copied" : "Copy as markdown"}
        </button>
        <button
          type="button"
          onClick={onRerun}
          disabled={!accepted}
          title={accepted ? "Apply the accepted edits to your CV and re-check against the same requirements" : "Accept an edit first"}
          className="border border-[var(--color-ink)] bg-[var(--color-ink)] px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85 disabled:opacity-40"
        >
          Re-check my fit with these edits
        </button>
      </div>

      <div className="max-h-[70vh] overflow-y-auto whitespace-pre-wrap p-5 text-[13px] leading-relaxed">
        {parts.map((p, i) =>
          "edit" in p ? (
            <span
              key={p.edit.id}
              ref={(el) => {
                marks.current[p.edit.id] = el;
              }}
              className={
                p.edit.status === "accepted"
                  ? "bg-[var(--color-carry)]/12 decoration-[var(--color-carry)]"
                  : "block my-2 border-l-2 border-[var(--color-carry)] bg-[var(--color-carry)]/8 py-2 pl-3 whitespace-normal"
              }
            >
              {p.edit.status === "accepted" ? (
                p.edit.proposed
              ) : (
                <>
                  <del className="block text-[var(--color-muted)]">{p.text}</del>
                  <ins className="mt-1 block no-underline">
                    <Placeholders text={p.edit.proposed} />
                  </ins>
                  <span className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => onAccept(p.edit.id)}
                      className="border border-[var(--color-carry)] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--color-carry)] hover:bg-[var(--color-carry)]/10"
                    >
                      Accept
                    </button>
                    <button
                      type="button"
                      onClick={() => onReject(p.edit.id)}
                      className="border border-[var(--color-rule)] px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-[var(--color-muted)] hover:border-[var(--color-ink)]"
                    >
                      Reject
                    </button>
                  </span>
                </>
              )}
            </span>
          ) : (
            <span key={i}>{p.text}</span>
          ),
        )}
      </div>
    </div>
  );
}

/** {{placeholders}} highlighted, so the user sees which figures are theirs to fill. */
function Placeholders({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\{\{[^}]*\}\})/g).map((part, i) =>
        /^\{\{/.test(part) ? (
          <mark
            key={i}
            className="bg-[var(--color-gap)]/20 px-0.5 font-mono text-[12px] text-[var(--color-gap)]"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </>
  );
}
