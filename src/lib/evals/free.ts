import { delivery, type Debrief, type Delivery } from "@/lib/pipeline/debrief";
import { agreement, humanDebrief, overlap, type Agreement, type HumanLabels, type LevelPair } from "./metrics";
import { checkCall, spread, type Hit } from "./callRules";
import { waitOf } from "@/lib/voice/timing";
import { readFor, type Kept, type KeptCall, type KeptInterview, type KeptRead } from "./types";
import type { JobTarget } from "@/lib/schema";

/**
 * The evals that cost nothing: plain code over stored records. Pure, so the
 * admin page computes them fresh on every load — always current, nothing to
 * trigger, nothing to store — and the scripts run the same functions.
 */

export type DebriefVsLabels = {
  levels: LevelPair[];
  agreement: Agreement;
  /** "Not reached" calls that match, out of labelled requirements. */
  coverage: [number, number];
  /** Share of the owner's top-3 practise-first the debrief also picked. */
  practiseOverlap: number;
  humanPractise: string[];
};

export function debriefVsLabels(debrief: Debrief, labels: HumanLabels, target: JobTarget): DebriefVsLabels {
  const levels: LevelPair[] = [];
  let agree = 0;
  let total = 0;
  for (const f of debrief.findings) {
    const l = labels[f.requirementId];
    if (l === undefined) continue;
    total++;
    if ((l === "nc") === !f.covered) agree++;
    if (l !== "nc") levels.push({ id: f.requirementId, candidate: f.covered ? f.spokenLevel : 0, reference: l });
  }
  const human = humanDebrief(debrief.findings, labels, target);
  return {
    levels,
    agreement: agreement(levels),
    coverage: [agree, total],
    practiseOverlap: overlap(debrief.practise, human.practise),
    humanPractise: human.practise,
  };
}

export type Latency = ReturnType<typeof spread>;

/** One practice round: the interview, what it was scored against, and the calls around it. */
export type Session = {
  ref: string;
  endedAt: string;
  title: string;
  build: string | null;
  interview: KeptInterview;
  read?: KeptRead;
  debrief?: Debrief;
  labels?: HumanLabels;
  reviews: KeptCall[];
  leads: Array<Hit & { where: "interview" | "review" }>;
  interviewLatency: Latency;
  reviewLatency: Latency;
  delivery: Delivery;
  vsLabels?: DebriefVsLabels;
};

export function sessions(kept: Kept): Session[] {
  return kept.interviews
    .map((interview): Session => {
      const endedAt = interview.payload.endedAt;
      const read = readFor(kept, interview);
      const debrief = kept.debriefs.get(endedAt);
      const labels = kept.labels.get(endedAt);
      const reviews = kept.calls.filter((c) => c.payload.interviewEndedAt === endedAt);
      const turns = interview.payload.turns;
      const leads = [
        ...checkCall(turns.map((t) => ({ role: t.role, text: t.text, at: t.t })), "interviewer").map((h) => ({ ...h, where: "interview" as const })),
        ...reviews.flatMap((r) => checkCall(r.payload.captions, "coach").map((h) => ({ ...h, where: "review" as const }))),
      ];
      return {
        ref: endedAt,
        endedAt,
        title: read?.payload.result.target.title ?? interview.payload.role ?? "Interview",
        build: interview.payload._stamp?.build ?? null,
        interview,
        read,
        debrief,
        labels,
        reviews,
        leads,
        interviewLatency: spread(turns.map(waitOf).filter((x): x is number => x !== undefined)),
        reviewLatency: spread(reviews.flatMap((r) => r.payload.captions.map(waitOf)).filter((x): x is number => x !== undefined)),
        delivery: delivery(turns),
        vsLabels: debrief && labels && read ? debriefVsLabels(debrief, labels, read.payload.result.target) : undefined,
      };
    })
    .sort((a, b) => b.endedAt.localeCompare(a.endedAt));
}

/** Across sessions, grouped by build — so a prompt change shows up as a step. */
export function overview(list: Session[]) {
  const byBuild = new Map<string, Session[]>();
  for (const s of list) {
    const k = s.build ?? "unstamped";
    byBuild.set(k, [...(byBuild.get(k) ?? []), s]);
  }
  const summarise = (ss: Session[]) => ({
    sessions: ss.length,
    labelled: ss.filter((s) => s.vsLabels).length,
    debrief: agreement(ss.flatMap((s) => s.vsLabels?.levels ?? [])),
    practiseOverlap: avg(ss.filter((s) => s.vsLabels).map((s) => s.vsLabels!.practiseOverlap)),
    leads: ss.reduce((n, s) => n + s.leads.length, 0),
    interviewLatency: spread(ss.flatMap((s) => s.interview.payload.turns.map(waitOf).filter((x): x is number => x !== undefined))),
    fillersPer100: avg(ss.map((s) => s.delivery.fillersPer100)),
  });
  return {
    all: summarise(list),
    builds: [...byBuild.entries()].map(([build, ss]) => ({ build, ...summarise(ss) })),
  };
}

function avg(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}
