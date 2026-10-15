import { z } from "zod";
import { Level, type JobTarget, type RequirementMatch } from "@/lib/schema";
import { isGrounded } from "./validate";

/**
 * The interview debrief: what the user SAID, scored with the same discipline
 * as the read scores what they WROTE.
 *
 * One model call judges each requirement the interview asked about, quoting
 * the user's own turn. Then plain code decides what survives:
 *
 *  - a quote must be in the user's own turns — never the interviewer's. An
 *    interviewer's paraphrase that the user agreed to is not the user's
 *    evidence, and a model reading a transcript will happily cite it;
 *  - the quote must be in the turn it cites, so the timestamp shown is true;
 *  - a short turn that only agrees with the interviewer ("Yes, that's right")
 *    is capped at level 1: agreeing is not demonstrating;
 *  - a level above 0 needs a surviving quote; a requirement the model never
 *    returned is "not covered", not failed.
 *
 * (The model call itself is in debriefScore.ts, server-only; this file is
 * pure so the pages can share its types and helpers.)
 *
 * Then the comparison with the CV is arithmetic, not opinion: undersold,
 * unsupported, or consistent — the part that makes this more than a mock
 * interview.
 */

export type Turn = {
  /** U1, U2… for the user; A1, A2… for the interviewer. */
  id: string;
  role: "user" | "agent";
  text: string;
  /** Seconds into the call. */
  t: number;
};

/** Number raw call messages into turns. Pure, so a transcript replays identically. */
export function numberTurns(
  messages: Array<{ role: "user" | "agent"; text: string; t: number }>,
): Turn[] {
  let u = 0;
  let a = 0;
  return messages
    .filter((m) => m.text.trim())
    .map((m) => ({
      id: m.role === "user" ? `U${++u}` : `A${++a}`,
      role: m.role,
      text: m.text.trim(),
      t: Math.max(0, Math.round(m.t)),
    }));
}

export const SpokenFinding = z.object({
  requirementId: z.string(),
  level: Level,
  turnId: z.string().nullable().describe("The user turn (U-number) the quote comes from, or null"),
  quote: z
    .string()
    .nullable()
    .describe("The user's own words, copied exactly from that turn, or null"),
  missing: z
    .string()
    .describe("What a stronger answer would have included, addressed to the candidate"),
});
export type SpokenFinding = z.infer<typeof SpokenFinding>;

export const DebriefOutput = z.object({ findings: z.array(SpokenFinding) });

export type Comparison = "undersold" | "unsupported" | "consistent" | null;

export type ValidatedFinding = {
  requirementId: string;
  requirement: string;
  /** False when the interview never reached it — shown as "not covered", not failed. */
  covered: boolean;
  spokenLevel: number;
  cvLevel: number;
  turnId: string | null;
  quote: string | null;
  /** Seconds into the call, for the cited turn. */
  t: number | null;
  missing: string;
  comparison: Comparison;
  /** The best CV quote for this requirement, for "your CV shows X". */
  cvQuote: string | null;
};

export type Debrief = {
  findings: ValidatedFinding[];
  /** Requirement ids, most worth practising first. */
  practise: string[];
  flags: string[];
  modelSpec: string | null;
  scoredAt: string;
};

/** Words in a turn, for the confirmation cap. */
function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Below this many words, a turn that follows the interviewer is treated as agreement. */
export const CONFIRMATION_WORDS = 8;

export function compare(cvLevel: number, spokenLevel: number, covered: boolean): Comparison {
  if (!covered) return null;
  if (cvLevel >= 2 && spokenLevel <= 1) return "undersold";
  if (spokenLevel >= 3 && cvLevel <= 1) return "unsupported";
  if (cvLevel >= 2 && spokenLevel >= 2) return "consistent";
  return null;
}

export function validateDebrief(args: {
  raw: SpokenFinding[];
  turns: Turn[];
  askedIds: string[];
  target: JobTarget;
  cvMatches: RequirementMatch[];
}): { findings: ValidatedFinding[]; flags: string[] } {
  const { turns, askedIds, target, cvMatches } = args;
  const flags: string[] = [];
  const userTurns = turns.filter((t) => t.role === "user");
  const userText = userTurns.map((t) => t.text).join("\n");
  const byTurn = new Map(turns.map((t, i) => [t.id, { turn: t, prev: turns[i - 1] }]));
  const reqById = new Map(target.requirements.map((r) => [r.id, r]));
  const cvById = new Map(cvMatches.map((m) => [m.requirementId, m]));

  const firstById = new Map<string, SpokenFinding>();
  for (const f of args.raw) {
    if (!askedIds.includes(f.requirementId)) {
      flags.push(`${f.requirementId}: not in the interview plan, ignored`);
      continue;
    }
    if (!firstById.has(f.requirementId)) firstById.set(f.requirementId, f);
  }

  const findings = askedIds
    .filter((id) => reqById.has(id))
    .map((id): ValidatedFinding => {
      const req = reqById.get(id)!;
      const cv = cvById.get(id);
      const cvLevel = cv?.level ?? 0;
      const cvQuote = cv?.supporting[0]?.quote ?? null;
      const f = firstById.get(id);
      if (!f) {
        return {
          requirementId: id, requirement: req.text, covered: false, spokenLevel: 0, cvLevel,
          turnId: null, quote: null, t: null,
          missing: "The interview did not get to this.", comparison: null, cvQuote,
        };
      }

      let level = f.level;
      let quote = f.quote?.trim() || null;
      let turnId = f.turnId?.trim().toUpperCase() || null;

      if (quote) {
        if (!isGrounded(quote, userText)) {
          flags.push(`${id}: quote is not in anything the candidate said (it may be the interviewer's words), removed — "${quote.slice(0, 100)}"`);
          quote = null;
          turnId = null;
        } else {
          const cited = turnId ? byTurn.get(turnId) : undefined;
          if (!cited || cited.turn.role !== "user" || !isGrounded(quote, cited.turn.text)) {
            // The words are real but the citation is wrong: find the turn
            // they actually came from, so the timestamp shown is true.
            const real = userTurns.find((t) => isGrounded(quote!, t.text));
            turnId = real?.id ?? null;
          }
        }
      }

      if (level > 0 && !quote) {
        flags.push(`${id}: level ${level} had no quote from the candidate's own words, lowered to 0`);
        level = 0;
      }

      const cited = turnId ? byTurn.get(turnId) : undefined;
      if (
        cited &&
        level > 1 &&
        words(cited.turn.text) < CONFIRMATION_WORDS &&
        cited.prev?.role === "agent"
      ) {
        flags.push(`${id}: a short reply agreeing with the interviewer is not a demonstration, capped at 1`);
        level = 1;
      }

      return {
        requirementId: id,
        requirement: req.text,
        covered: true,
        spokenLevel: level,
        cvLevel,
        turnId,
        quote,
        t: cited?.turn.t ?? null,
        missing: f.missing,
        comparison: compare(cvLevel, level, true),
        cvQuote,
      };
    });

  return { findings, flags };
}

/**
 * What to practise first: undersold strengths (the cheapest fix — the
 * evidence exists, it just was not said), then weak answers on what the
 * posting weights most. Deterministic.
 */
export function practiseOrder(findings: ValidatedFinding[], target: JobTarget): string[] {
  const weight = new Map(
    target.requirements.map((r) => [r.id, r.weight * (r.mustHave ? 2 : 1)]),
  );
  const rank = (f: ValidatedFinding) =>
    (f.comparison === "undersold" ? 1000 : 0) +
    (f.covered ? (3 - f.spokenLevel) * 100 : 50) +
    (weight.get(f.requirementId) ?? 0);
  return findings
    .filter((f) => !f.covered || f.spokenLevel < 3)
    .sort((a, b) => rank(b) - rank(a))
    .slice(0, 3)
    .map((f) => f.requirementId);
}

/** Seconds as m:ss, for timestamps. */
export function clock(t: number | null): string {
  if (t === null) return "";
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}
