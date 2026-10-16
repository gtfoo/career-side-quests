import type { EvalRun } from "@/lib/store/evalRuns";
import type { SessionReview } from "@/lib/evals/review";
import { describe, pct, type Agreement } from "@/lib/evals/metrics";

/** Shared pieces of the admin pages. Server components. */

export function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <section className="flex flex-col gap-2 border border-[var(--color-rule)] bg-[var(--color-surface)] p-4">
      <h2 className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">{title}</h2>
      {children}
      {note && <p className="text-[11px] text-[var(--color-faint)]">{note}</p>}
    </section>
  );
}

export function Stat({ value, label, warn }: { value: string; label: string; warn?: boolean }) {
  return (
    <div className="flex flex-col">
      <span className={`font-serif text-2xl font-semibold ${warn ? "text-[var(--color-gap)]" : ""}`}>{value}</span>
      <span className="text-[12px] text-[var(--color-muted)]">{label}</span>
    </div>
  );
}

export function agreementLine(a: Agreement): string {
  return a.n ? describe(a) : "nothing to compare yet";
}

const KIND_NAME: Record<string, string> = {
  reads: "Eval 1 · quick read vs other-lab reference",
  rescore: "Eval 2 · debriefs re-scored on both labs",
  agent_tests: "Eval 3a · ElevenLabs agent tests",
  review: "AI review of a session",
};

export function RunCard({ run }: { run: EvalRun }) {
  const result = run.result as { report?: string } | SessionReview | null;
  return (
    <details className="border border-[var(--color-rule)] bg-[var(--color-surface)]" open={run.status === "running" || run.kind === "review"}>
      <summary className="flex cursor-pointer flex-wrap items-center gap-3 p-3 text-sm">
        <span
          className={`font-mono text-[10px] uppercase tracking-wider ${
            run.status === "done" ? "text-[var(--color-carry)]" : run.status === "failed" ? "text-[var(--color-block)]" : "text-[var(--color-gap)]"
          }`}
        >
          {run.status === "running" ? "running…" : run.status}
        </span>
        <span>{KIND_NAME[run.kind] ?? run.kind}</span>
        <span className="ml-auto font-mono text-[10px] text-[var(--color-faint)]">{run.created_at.slice(0, 16).replace("T", " ")}</span>
      </summary>
      <div className="border-t border-[var(--color-rule)] p-3 text-[13px]">
        {run.error && <p className="text-[var(--color-block)]">{run.error}</p>}
        {result && "recommendations" in result ? (
          <ReviewView review={result} />
        ) : result && "report" in result && result.report ? (
          <pre className="whitespace-pre-wrap font-sans leading-relaxed">{result.report}</pre>
        ) : run.status === "running" ? (
          <p className="text-[var(--color-muted)]">Working — this page refreshes itself.</p>
        ) : null}
      </div>
    </details>
  );
}

const SEVERITY_TONE: Record<string, string> = {
  high: "text-[var(--color-block)]",
  medium: "text-[var(--color-gap)]",
  low: "text-[var(--color-muted)]",
};

export function ReviewView({ review }: { review: SessionReview }) {
  return (
    <div className="flex flex-col gap-3">
      <p className="leading-relaxed">{review.summary}</p>
      {review.recommendations.map((r, i) => (
        <div key={i} className="flex flex-col gap-1.5 border-l-2 border-[var(--color-rule)] pl-3">
          <div className="flex flex-wrap items-baseline gap-2">
            <span className={`font-mono text-[10px] uppercase tracking-wider ${SEVERITY_TONE[r.severity]}`}>{r.severity}</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">{r.area.replace("_", " ")}</span>
          </div>
          <p>{r.finding}</p>
          {r.evidence.map((e, j) => (
            <q key={j} className="block text-[12px] text-[var(--color-muted)]">
              {e.at ? `[${e.at}] ` : ""}
              {e.speaker}: {e.quote}
            </q>
          ))}
          <p>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">Change </span>
            {r.change}
          </p>
          {r.test && (
            <p className="text-[12px] text-[var(--color-muted)]">
              <span className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">Regression test </span>
              {r.test}
            </p>
          )}
        </div>
      ))}
      <p className="text-[11px] text-[var(--color-faint)]">
        {review.modelSpec ? `Reviewed by ${review.modelSpec}. ` : ""}
        {review.dropped ? `${review.dropped} recommendation(s) dropped: their quotes were not in the transcript.` : "Every quote was checked against the transcript."}
      </p>
    </div>
  );
}

export { pct };
