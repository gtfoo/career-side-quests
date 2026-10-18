import { OWNER_RETENTION_DAYS } from "@/lib/voice/ownerAgent";
import { RETENTION_DAYS } from "@/lib/store/retention";

/**
 * Every kind of data the product touches, who processes it, and where it is
 * kept (owner, 2026-10-18). Stated per item rather than as one promise,
 * because the answers differ: the voice is never recorded, the posting is
 * public, the CV is the sensitive one. Owner mode (KEEP_DATA_FOR) changes
 * where things are kept, so the table says so instead of a footnote.
 *
 * Keep it true. Each row restates something enforced elsewhere: the provider
 * gate (mayTrainOnInput, agentLlmSafe, backup_llm_config), zero retention on
 * the shared agents, record_voice off, kept.ts. Change those and this changes.
 */
type Row = { what: string; processed: string; kept: string; owner?: string };

const ROWS: Row[] = [
  {
    what: "Your CV",
    processed:
      "Read on our server and scored by OpenAI or Anthropic. In a call, ElevenLabs and the agent's model (Claude; if it is slow, Claude Haiku or GPT-5.4 mini) see it so they can ask about and rewrite your real lines.",
    kept: "In this browser only, until you delete it here.",
    owner: `Also on our server for your account. ElevenLabs keeps each call's record, which includes what the agent was told, for ${OWNER_RETENTION_DAYS} days.`,
  },
  {
    what: "The job posting",
    processed: "Public text. Read on our server; any of OpenAI, Anthropic or Google may pull the requirements from it.",
    kept: "In this browser.",
    owner: "Also on our server, with the read.",
  },
  {
    what: "Your read (the scores and quotes)",
    processed: "Worked out on our server; the score is arithmetic in our code, not a model's opinion.",
    kept: `In this browser. If you save it to your account, the result (never the CV) is kept for ${RETENTION_DAYS} days.`,
    owner: "Also on our server, with the CV and posting it was scored against.",
  },
  {
    what: "Your voice (the audio)",
    processed: "Streamed to ElevenLabs during the call and turned into text as you speak.",
    kept: "Never recorded or stored, by ElevenLabs or by us: voice recording is off on every agent.",
    owner: "The same: no audio is kept for your calls either.",
  },
  {
    what: "The call record at ElevenLabs",
    processed: "ElevenLabs runs the call and keeps a record of it.",
    kept: "Only how long the call lasted and why it ended. No transcript and no audio (zero-retention mode).",
    owner: `The transcript, what the agent was told for that call (your CV and read included), and ElevenLabs' evaluation of it, for ${OWNER_RETENTION_DAYS} days. No audio, and nothing is redacted.`,
  },
  {
    what: "Call transcripts (interview and coach)",
    processed:
      "Built in this browser as you talk. Sent to our server to score your answers (OpenAI or Anthropic) and to brief your coach, then discarded there.",
    kept: "The last interview in this browser; ElevenLabs keeps nothing (zero-retention mode).",
    owner: `Also on our server for your account. ElevenLabs keeps the transcript for ${OWNER_RETENTION_DAYS} days and evaluates it with GPT-5.`,
  },
  {
    what: "Your debrief",
    processed: "One model call (OpenAI or Anthropic), then checked in our code against your own words.",
    kept: "In this browser.",
    owner: "Also on our server, with your own scores of it.",
  },
  {
    what: "CV edits and ticked statements",
    processed: "Checked in this browser; a re-check sends them to our server with the read.",
    kept: "In this browser. Your uploaded CV is never overwritten.",
    owner: "The re-check that uses them is also kept on our server.",
  },
  {
    what: "Your GitHub username",
    processed: "Only if you ask the coach to look: our server reads your public profile from GitHub.",
    kept: "Nothing is kept.",
  },
  {
    what: "Your sign-in email",
    processed: "Used to send your sign-in link, through Resend.",
    kept: "On our server with your account, until you delete the account.",
  },
];

export function DataUse({ keeping }: { keeping: boolean }) {
  return (
    <details className="group border border-[var(--color-rule)] bg-[var(--color-surface)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm">
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
          How your data is processed and kept
        </span>
        <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)] group-open:hidden">Show ▾</span>
        <span className="hidden font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)] group-open:inline">Hide ▴</span>
      </summary>
      <div className="flex flex-col gap-3 px-4 pb-4">
        {keeping && (
          <p className="border-l-2 border-[var(--color-gap)] pl-3 text-[13px]">
            <strong>Owner mode is on for your account</strong>, so more is kept than for anyone else. The extra is marked below.
          </p>
        )}
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-[13px] leading-snug">
            <thead>
              <tr className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
                <th className="w-[19%] border-b border-[var(--color-rule)] py-2 pr-3 font-normal">What</th>
                <th className="w-[43%] border-b border-[var(--color-rule)] py-2 pr-3 font-normal">Who processes it</th>
                <th className="border-b border-[var(--color-rule)] py-2 font-normal">Where it is kept</th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.what} className="align-top">
                  <td className="border-b border-[var(--color-rule)]/60 py-2 pr-3 font-medium">{r.what}</td>
                  <td className="border-b border-[var(--color-rule)]/60 py-2 pr-3 text-[var(--color-muted)]">{r.processed}</td>
                  <td className="border-b border-[var(--color-rule)]/60 py-2">
                    {r.kept}
                    {keeping && r.owner && (
                      <span className="mt-1 block text-[var(--color-gap)]">Owner mode: {r.owner}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-[var(--color-muted)]">
          None of these providers may train on it: OpenAI&rsquo;s and Anthropic&rsquo;s API terms do not, and this workspace is opted out of training at ElevenLabs. A provider whose terms allow training is blocked from your CV in code, including as a fallback.
        </p>
      </div>
    </details>
  );
}
