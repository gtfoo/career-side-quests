import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { PRODUCT } from "@/config/product";
import { keptFor, owner } from "@/lib/evals/owner";
import { overview, sessions } from "@/lib/evals/free";
import { listRuns } from "@/lib/store/evalRuns";
import { pct } from "@/lib/evals/metrics";
import { AutoRefresh, RunButton } from "./controls";
import { Card, RunCard, Stat, agreementLine } from "./parts";

/**
 * The owner's eval dashboard. Free evals (debrief vs your scores, rule
 * checks, latency, delivery) are computed from the stored records on every
 * load — always current, nothing to trigger. The evals that cost money run
 * from the buttons below, in the background, and their reports are kept.
 *
 * Owner only (the KEEP_DATA_FOR allowlist); everyone else gets a 404.
 */
export default async function AdminPage() {
  await connection();
  const user = await owner();
  if (!user) notFound();

  const list = sessions(keptFor(user.id));
  const ov = overview(list);
  const runs = listRuns(user.id).filter((r) => r.kind !== "review");
  const a = ov.all;

  return (
    <main className="mx-auto flex max-w-[1100px] flex-col gap-6 px-6 pb-24">
      <AutoRefresh active={runs.some((r) => r.status === "running")} />
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/" className="font-mono text-xs font-semibold uppercase tracking-[0.28em]">
          {PRODUCT.name}
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">Admin · evals</span>
      </header>
      <h1 className="font-serif text-3xl font-semibold">How the system is doing</h1>

      <div className="grid grid-cols-4 gap-4">
        <Card title="Practice sessions">
          <Stat value={`${a.sessions}`} label={`${a.labelled} scored by you`} />
        </Card>
        <Card title="Debrief vs your scores" note="Bias above 0: the debrief scores higher than you.">
          <Stat value={a.debrief.n ? pct(a.debrief.within1) : "—"} label="within one level" warn={a.debrief.n > 0 && a.debrief.within1 < 0.8} />
          <span className="text-[12px] text-[var(--color-muted)]">{agreementLine(a.debrief)}</span>
        </Card>
        <Card title="Rule-check leads" note="A lead is a line to look at, not a verdict.">
          <Stat value={`${a.leads}`} label="across all calls" warn={a.leads > 0} />
        </Card>
        <Card title="Interviewer reply time" note="From your words being transcribed to its voice starting.">
          <Stat
            value={a.interviewLatency ? `${a.interviewLatency.median.toFixed(1)}s` : "—"}
            label={a.interviewLatency ? `median · 90th percentile ${a.interviewLatency.p90.toFixed(1)}s` : "no timed replies yet"}
            warn={(a.interviewLatency?.median ?? 0) > 2.5}
          />
        </Card>
      </div>

      {ov.builds.length > 1 && (
        <Card title="By version" note="Each record is stamped with the build that produced it, so a prompt change shows up as a step here.">
          <table className="w-full text-left text-[13px]">
            <thead className="font-mono text-[10px] uppercase tracking-wider text-[var(--color-faint)]">
              <tr>
                <th className="py-1">Build</th>
                <th>Sessions</th>
                <th>Debrief vs you</th>
                <th>Practise-first shared</th>
                <th>Leads</th>
                <th>Reply median</th>
              </tr>
            </thead>
            <tbody>
              {ov.builds.map((b) => (
                <tr key={b.build} className="border-t border-[var(--color-rule)]/60">
                  <td className="py-1.5 font-mono text-[11px]">{b.build}</td>
                  <td>{b.sessions}</td>
                  <td>{b.debrief.n ? `${pct(b.debrief.within1)} within one, bias ${b.debrief.bias >= 0 ? "+" : ""}${b.debrief.bias.toFixed(2)}` : "—"}</td>
                  <td>{b.practiseOverlap !== null ? pct(b.practiseOverlap) : "—"}</td>
                  <td>{b.leads}</td>
                  <td>{b.interviewLatency ? `${b.interviewLatency.median.toFixed(1)}s` : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <Card title="Run an eval" note="These make paid calls, so each runs only when you click. They run on the server; results appear below.">
        <div className="grid grid-cols-3 gap-6">
          <RunButton kind="reads" label="Eval 1 · quick read" cost="Model calls on OpenAI and Anthropic: a detailed read per stored read, up to 5. A few minutes each." />
          <RunButton kind="rescore" label="Eval 2 · re-score debriefs" cost="One model call per interview you scored, on each lab's fast model. Cheap." />
          <RunButton kind="agent_tests" label="Eval 3a · agent tests" cost="ElevenLabs credits: 9 tests × the repeat count." repeatChoice />
        </div>
      </Card>

      {runs.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-serif text-xl font-semibold">Eval runs</h2>
          {runs.map((r) => (
            <RunCard key={r.id} run={r} />
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-serif text-xl font-semibold">Sessions</h2>
        {list.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">No interviews stored yet. Do one in owner mode and it appears here.</p>
        ) : (
          <div className="border border-[var(--color-rule)] bg-[var(--color-surface)]">
            {list.map((s) => (
              <Link
                key={s.ref}
                href={`/admin/session/${encodeURIComponent(s.ref)}`}
                className="grid grid-cols-[150px_1fr_160px_110px_110px] items-center gap-3 border-b border-[var(--color-rule)]/60 p-3 text-[13px] last:border-b-0 hover:bg-[var(--color-ink)]/5"
              >
                <span className="font-mono text-[11px] text-[var(--color-faint)]">{s.endedAt.slice(0, 16).replace("T", " ")}</span>
                <span>{s.title}</span>
                <span className="text-[var(--color-muted)]">
                  {s.vsLabels ? `vs you: ${pct(s.vsLabels.agreement.within1)} within one` : s.debrief ? "not scored by you" : "no debrief"}
                </span>
                <span className={s.leads.length ? "text-[var(--color-gap)]" : "text-[var(--color-muted)]"}>
                  {s.leads.length} lead{s.leads.length === 1 ? "" : "s"}
                </span>
                <span className="text-[var(--color-muted)]">{s.reviews.length ? "reviewed" : "no review"}</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
