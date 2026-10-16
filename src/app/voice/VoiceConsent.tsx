"use client";

import { useEffect, useState } from "react";
import { OWNER_RETENTION_DAYS } from "@/lib/voice/ownerAgent";

/**
 * Shown once, before the first call. Every line is a fact about what happens
 * to the call, stated before the microphone opens rather than in a policy
 * page — the same principle as the disclosure at the CV upload.
 *
 * Owner mode changes two of those facts — the owner's calls go to agents
 * ElevenLabs keeps and evaluates, and our server keeps the transcript — so
 * the owner is told those instead. The server says which applies.
 */
export function VoiceConsent({ onAccept }: { onAccept: () => void }) {
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    fetch("/api/keep")
      .then((r) => r.json())
      .then((d) => setOwner(Boolean(d?.keeping)))
      .catch(() => {});
  }, []);
  return (
    <div className="flex flex-col gap-3 border-l-2 border-[var(--color-carry)] bg-[var(--color-carry)]/8 p-4">
      <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-carry)]">
        Before your first call
      </span>
      <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-relaxed">
        <li>You&rsquo;ll be talking to an AI, not a person.</li>
        <li>
          Your voice, your read and your CV text go to ElevenLabs, which runs
          the call, and to the AI model behind it (Anthropic&rsquo;s Claude),
          so the coach can suggest rewrites of your actual lines.
        </li>
        {owner ? (
          <>
            <li>
              <strong>Owner mode.</strong> ElevenLabs keeps the transcript of
              your calls for {OWNER_RETENTION_DAYS} days, so it can evaluate each
              one (results on /admin). It records no audio and does not train on
              it.
            </li>
            <li>
              The call transcript is also kept on our server for your account.
              Download or delete it on your account page.
            </li>
          </>
        ) : (
          <>
            <li>
              The calls run in zero-retention mode: ElevenLabs is set not to keep
              recordings or transcripts.
            </li>
            <li>
              The live captions and any CV edits stay in this browser. Nothing from
              the call is stored on our server, and deleting your read here deletes
              them too.
            </li>
          </>
        )}
      </ul>
      <button
        type="button"
        onClick={onAccept}
        className="self-start border border-[var(--color-ink)] bg-[var(--color-ink)] px-4 py-2 font-mono text-[11px] uppercase tracking-wider text-[var(--color-paper)] hover:opacity-85"
      >
        I understand
      </button>
    </div>
  );
}
