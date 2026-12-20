import type { EvalRun } from "@/lib/store/evalRuns";
import type { SessionReview } from "@/lib/evals/review";
import { describe, pct, type Agreement } from "@/lib/evals/metrics";
import type { CallAnalysis } from "@/lib/voice/elevenlabs";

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

const RESULT_TONE: Record<string, string> = {
  success: "text-[var(--color-carry)]",
  failure: "text-[var(--color-block)]",
  unknown: "text-[var(--color-faint)]",
};

/**
 * ElevenLabs' post-call evaluation of one call: a verdict and rationale per
 * criterion, then what it extracted. `names` maps a criterion or field id to
 * the name in agents/evaluation/.
 */
export function ElevenLabsEval({ analysis, names }: { analysis: CallAnalysis | null; names: Record<string, string> }) {
  if (!analysis) {
    return <span className="text-[13px] text-[var(--color-muted)]">Not available — this call ran on a zero-retention agent, or ElevenLabs could not be reached.</span>;
  }
  if (analysis.status !== "done" || !analysis.criteria.length) {
    return (
      <div className="flex flex-col gap-3">
        <CallHealth analysis={analysis} />
        <span className="text-[13px] text-[var(--color-muted)]">ElevenLabs is still analysing this call ({analysis.status}). Refresh in a minute.</span>
      </div>
    );
  }
  const passed = analysis.criteria.filter((c) => c.result === "success").length;
  const judged = analysis.criteria.filter((c) => c.result !== "unknown").length;
  return (
    <div className="flex flex-col gap-3">
      <CallHealth analysis={analysis} />
      <Stat value={`${passed}/${judged}`} label="criteria met (unknowns excluded)" warn={passed < judged} />
      {analysis.summary && <p className="text-[13px] text-[var(--color-muted)]">{analysis.summary}</p>}
      {analysis.criteria.map((c) => (
        <div key={c.id} className="grid grid-cols-[220px_80px_1fr] gap-3 border-t border-[var(--color-rule)]/60 py-1.5 text-[13px]">
          <span>{names[c.id] ?? c.id}</span>
          <span className={`font-mono text-[11px] uppercase ${RESULT_TONE[c.result] ?? ""}`}>{c.result}</span>
          <span className="text-[var(--color-muted)]">{c.rationale}</span>
        </div>
      ))}
      {analysis.data.length > 0 && (
        <div className="flex flex-col gap-1 pt-1">
          <h3 className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">Extracted</h3>
          {analysis.data.map((d) => (
            <div key={d.id} className="grid grid-cols-[220px_1fr] gap-3 text-[13px]">
              <span className="text-[var(--color-muted)]">{d.id.replace(/_/g, " ")}</span>
              <span>{d.value === null || d.value === "" ? "—" : String(d.value)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The median of a list, or null. */
function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * How the call went, from ElevenLabs' side: why it ended (a call that ends
 * after one exchange is a failure to explain, not a short conversation), and
 * where each reply's time went, per metric, median and slowest.
 */
function CallHealth({ analysis }: { analysis: CallAnalysis }) {
  const { ended, turns } = analysis;
  const names = [...new Set(turns.flatMap((t) => Object.keys(t.metrics)))].sort();
  const llms = [...new Set(turns.map((t) => t.llm).filter(Boolean))];
  const badEnd = ended.error || (ended.reason && !/client|user|end_call|agent ended|hang/i.test(ended.reason));
  return (
    <div className="flex flex-col gap-1.5 text-[13px]">
      <span className={badEnd ? "text-[var(--color-block)]" : "text-[var(--color-muted)]"}>
        Ended: {ended.reason || "unknown"}
        {ended.durationSecs !== null ? ` · ${ended.durationSecs}s` : ""}
        {ended.error ? ` · error: ${ended.error}` : ""}
        {llms.length ? ` · model: ${llms.join(", ")}` : ""}
        {turns.some((t) => t.interrupted) ? ` · ${turns.filter((t) => t.interrupted).length} reply(s) interrupted` : ""}
      </span>
      {ended.warnings.map((w, i) => (
        <span key={i} className="text-[var(--color-gap)]">Warning: {w}</span>
      ))}
      {names.length > 0 && (
        <div className="grid grid-cols-[260px_90px_90px] gap-x-3 font-mono text-[11px] text-[var(--color-muted)]">
          <span className="text-[var(--color-faint)]">reply timing (ElevenLabs)</span>
          <span className="text-[var(--color-faint)]">median</span>
          <span className="text-[var(--color-faint)]">slowest</span>
          {names.map((n) => {
            const xs = turns.map((t) => t.metrics[n]).filter((x): x is number => x !== undefined);
            return (
              <div key={n} className="contents">
                <span>{n.replace(/^convai_/, "")}</span>
                <span>{median(xs)?.toFixed(2)}s</span>
                <span>{Math.max(...xs).toFixed(2)}s</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
