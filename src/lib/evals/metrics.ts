import { compare, practiseOrder, type ValidatedFinding } from "@/lib/pipeline/debrief";
import type { JobTarget } from "@/lib/schema";

/**
 * The arithmetic of the evals, kept pure so it is tested like the scoring is.
 * Every eval here compares two sets of 0-3 levels — a candidate against a
 * reference — and the same few numbers answer the questions that matter:
 * how often they agree, and whether the candidate leans generous.
 */

export type LevelPair = { id: string; candidate: number; reference: number };

export type Agreement = {
  n: number;
  /** Share with identical levels. */
  exact: number;
  /** Share within one level. */
  within1: number;
  /** Mean of candidate − reference. Positive means the candidate scores higher: generous. */
  bias: number;
  /** How many the candidate scored higher, and lower. */
  higher: number;
  lower: number;
};

export function agreement(pairs: LevelPair[]): Agreement {
  const n = pairs.length;
  if (!n) return { n: 0, exact: 0, within1: 0, bias: 0, higher: 0, lower: 0 };
  const d = pairs.map((p) => p.candidate - p.reference);
  return {
    n,
    exact: d.filter((x) => x === 0).length / n,
    within1: d.filter((x) => Math.abs(x) <= 1).length / n,
    bias: d.reduce((s, x) => s + x, 0) / n,
    higher: d.filter((x) => x > 0).length,
    lower: d.filter((x) => x < 0).length,
  };
}

/** Of the items the reference picked, how many the candidate also picked (order ignored). */
export function overlap(candidate: string[], reference: string[]): number {
  if (!reference.length) return candidate.length ? 0 : 1;
  const c = new Set(candidate);
  return reference.filter((x) => c.has(x)).length / reference.length;
}

/** A human label per requirement: a level, or "nc" for "the interview didn't reach it". */
export type HumanLabels = Record<string, number | "nc">;

/**
 * The debrief the human labels imply: the model's findings with each level
 * replaced by the human's, and the comparison and practise order recomputed
 * by the same code. So "practise first" is compared like for like — same
 * arithmetic, different judge.
 */
export function humanDebrief(
  findings: ValidatedFinding[],
  labels: HumanLabels,
  target: JobTarget,
): { findings: ValidatedFinding[]; practise: string[] } {
  const relabelled = findings.map((f) => {
    const l = labels[f.requirementId];
    if (l === undefined) return f;
    const covered = l !== "nc";
    const spokenLevel = covered ? l : 0;
    return { ...f, covered, spokenLevel, comparison: compare(f.cvLevel, spokenLevel, covered) };
  });
  return { findings: relabelled, practise: practiseOrder(relabelled, target) };
}

export function pct(x: number): string {
  return `${Math.round(x * 100)}%`;
}

export function signed(x: number): string {
  return `${x >= 0 ? "+" : ""}${x.toFixed(2)}`;
}

/** One line a person can read: "n=12 · exact 58% · within one 92% · bias +0.33 (5 higher, 1 lower)". */
export function describe(a: Agreement): string {
  if (!a.n) return "no pairs to compare";
  return `n=${a.n} · exact ${pct(a.exact)} · within one ${pct(a.within1)} · bias ${signed(a.bias)} (${a.higher} higher, ${a.lower} lower)`;
}
