import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { keptFor, owner } from "@/lib/evals/owner";
import { sessions } from "@/lib/evals/free";
import { listRuns } from "@/lib/store/evalRuns";
import { pct } from "@/lib/evals/metrics";
import { stamp, waitOf } from "@/lib/voice/timing";
import { AutoRefresh, RunButton } from "../../controls";
import { Card, ElevenLabsEval, RunCard, Stat, agreementLine } from "../../parts";
import { callAnalysis } from "@/lib/voice/elevenlabs";
import hmEval from "../../../../../agents/evaluation/hiring-manager.json";
import coachEval from "../../../../../agents/evaluation/coach.json";

const NAMES: Record<string, string> = Object.fromEntries(
  [...hmEval.evaluation.criteria, ...coachEval.evaluation.criteria].map((c) => [c.id, c.name]),
);

/**
 * One practice session for review: its free evals, an AI review on request,
 * and the transcripts with timings and rule-check leads marked in place.
 */
export default async function AdminSession({ params }: { params: Promise<{ ref: string }> }) {
  await connection();
  const user = await owner();
  if (!user) notFound();
  const ref = decodeURIComponent((await params).ref);
  const s = sessions(keptFor(user.id)).find((x) => x.ref === ref);
  if (!s) notFound();

  const reviews = listRuns(user.id).filter((r) => r.kind === "review" && r.target === ref);
  const leadAt = new Set(s.leads.map((h) => `${h.where}|${h.text}`));
  const findings = s.debrief?.findings ?? [];
  // ElevenLabs' own evaluation, for calls made on the owner's agents. Fetched
  // live: it is ElevenLabs' record, kept there for OWNER_RETENTION_DAYS days, not ours.
  const [interviewEval, ...reviewEvals] = await Promise.all(
    [s.interview.payload.conversationId, ...s.reviews.map((r) => r.payload.conversationId)].map((id) =>
      id ? callAnalysis(id) : Promise.resolve(undefined),
    ),
  );

  return (
    <main className="mx-auto flex max-w-[1100px] flex-col gap-6 px-6 pb-24">
      <AutoRefresh active={reviews.some((r) => r.status === "running")} />
      <header className="flex items-center justify-between gap-4 py-5">
        <Link href="/admin" className="font-mono text-xs font-semibold uppercase tracking-[0.28em]">
          ← Admin
        </Link>
        <span className="font-mono text-[10px] uppercase tracking-[0.15em] text-[var(--color-faint)]">
          {s.endedAt.slice(0, 16).replace("T", " ")} · build {s.build ?? "unstamped"}
        </span>
      </header>
      <h1 className="font-serif text-3xl font-semibold">{s.title}</h1>

      <div className="grid grid-cols-4 gap-4">
        <Card title="Debrief vs your scores">
          {s.vsLabels ? (
            <>
              <Stat value={pct(s.vsLabels.agreement.within1)} label="within one level" warn={s.vsLabels.agreement.within1 < 0.8} />
              <span className="text-[12px] text-[var(--color-muted)]">{agreementLine(s.vsLabels.agreement)}</span>
              <span className="text-[12px] text-[var(--color-muted)]">practise-first shared: {pct(s.vsLabels.practiseOverlap)}</span>
            </>
          ) : (
            <span className="text-[13px] text-[var(--color-muted)]">Not scored by you yet — set &ldquo;Your score (eval)&rdquo; on the debrief page.</span>
          )}
        </Card>
        <Card title="Rule-check leads">
          <Stat value={`${s.leads.length}`} label="lines to look at" warn={s.leads.length > 0} />
        </Card>
        <Card title="Reply wait (after you stopped speaking)">
          <span className="text-[13px]">
            Interviewer: {s.interviewLatency ? `median ${s.interviewLatency.median.toFixed(1)}s, slowest ${s.interviewLatency.max.toFixed(1)}s` : "not timed"}
          </span>
          <span className="text-[13px]">
            Coach: {s.reviewLatency ? `median ${s.reviewLatency.median.toFixed(1)}s, slowest ${s.reviewLatency.max.toFixed(1)}s` : "not timed"}
          </span>
        </Card>
        <Card title="Your delivery">
          <span className="text-[13px]">{s.delivery.fillersPer100} fillers per 100 words</span>
          <span className="text-[13px]">{s.delivery.restarts} restarts · {s.delivery.long.length} answers over 2 min</span>
        </Card>
      </div>

      <Card title="AI review" note="Recommendations for the interviewer, coach, debrief scoring, read and product — each backed by quoted lines, checked against the transcript.">
        <RunButton kind="review" target={ref} label="Review this session" cost="One model call (OpenAI, a different lab from the Claude agents). Cents." />
        {reviews.map((r) => (
          <RunCard key={r.id} run={r} />
        ))}
      </Card>

      {findings.length > 0 && (
        <Card title="Debrief">
          {findings.map((f) => {
            const mine = s.labels?.[f.requirementId];
            const shipped = f.covered ? f.spokenLevel : "nc";
            return (
              <div key={f.requirementId} className="grid grid-cols-[1fr_120px_120px] gap-3 border-t border-[var(--color-rule)]/60 py-1.5 text-[13px]">
                <span>{f.requirement}</span>
                <span className="text-[var(--color-muted)]">debrief {shipped === "nc" ? "not reached" : shipped}</span>
                <span className={mine !== undefined && mine !== shipped ? "text-[var(--color-gap)]" : "text-[var(--color-muted)]"}>
                  you {mine === undefined ? "—" : mine === "nc" ? "not reached" : mine}
                </span>
              </div>
            );
          })}
        </Card>
      )}

      {interviewEval !== undefined && (
        <Card title="ElevenLabs evaluation · interview" note="ElevenLabs' post-call analysis on the owner's agents: each criterion in agents/evaluation/ judged by GPT-5, a different lab from the Claude agents.">
          <ElevenLabsEval analysis={interviewEval} names={NAMES} />
        </Card>
      )}

      <Card title="Interview transcript">
        {s.interview.payload.turns.map((t) => {
          const flagged = leadAt.has(`interview|${t.text.slice(0, 200)}`);
          return (
            <p key={t.id} className={`text-[13px] leading-relaxed ${flagged ? "bg-[var(--color-gap)]/10 px-1" : ""} ${t.role === "agent" ? "text-[var(--color-muted)]" : ""}`}>
              <span className="font-mono text-[10px] text-[var(--color-faint)]">
                [{stamp(t.t)}] {t.role === "user" ? "candidate" : "interviewer"}
                {waitOf(t) !== undefined ? ` · ~${waitOf(t)!.toFixed(1)}s wait` : ""}
                {flagged ? " · LEAD" : ""}
              </span>{" "}
              {t.text}
            </p>
          );
        })}
      </Card>

      {s.reviews.map((r, ri) => (
        <Card key={r.ref} title={`Coach review · ${r.ref.split("|")[1]?.slice(0, 16).replace("T", " ") ?? ""}`}>
          {reviewEvals[ri] !== undefined && <ElevenLabsEval analysis={reviewEvals[ri]!} names={NAMES} />}
          {r.payload.captions.map((c, i) => {
            const flagged = leadAt.has(`review|${c.text.slice(0, 200)}`);
            return (
              <p key={i} className={`text-[13px] leading-relaxed ${flagged ? "bg-[var(--color-gap)]/10 px-1" : ""} ${c.role === "agent" ? "text-[var(--color-muted)]" : ""}`}>
                <span className="font-mono text-[10px] text-[var(--color-faint)]">
                  [{stamp(c.at)}] {c.role === "user" ? "candidate" : "coach"}
                  {waitOf(c) !== undefined ? ` · ~${waitOf(c)!.toFixed(1)}s wait` : ""}
                  {flagged ? " · LEAD" : ""}
                </span>{" "}
                {c.text}
              </p>
            );
          })}
        </Card>
      ))}
    </main>
  );
}
