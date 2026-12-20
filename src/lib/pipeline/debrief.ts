import { z } from "zod";
import { Level, type JobTarget, type RequirementMatch } from "@/lib/schema";
import { FILLERS, isSpokenGrounded } from "./validate";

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
  /** Seconds into the call when the turn began (for the user: when the floor passed to them). */
  t: number;
  /** Seconds into the call when the turn's text arrived. Absent on older transcripts. */
  end?: number;
  /** Agent turns: reply latency, as measured by useCallLog. Display only. */
  afterText?: number;
  afterVoice?: number;
  /** User turns: seconds before their voice started, and mid-answer silences (mic level, approximate). */
  thinkSecs?: number;
  pauses?: number[];
};

/** Number raw call messages into turns. Pure, so a transcript replays identically. */
export function numberTurns(
  messages: Array<{
    role: "user" | "agent";
    text: string;
    t: number;
    end?: number;
    afterText?: number;
    afterVoice?: number;
    thinkSecs?: number;
    pauses?: number[];
  }>,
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
      ...(Number.isFinite(m.end) ? { end: Math.max(0, Math.round(m.end!)) } : {}),
      ...(Number.isFinite(m.afterText) ? { afterText: Math.round(m.afterText! * 10) / 10 } : {}),
      ...(Number.isFinite(m.afterVoice) ? { afterVoice: Math.round(m.afterVoice! * 10) / 10 } : {}),
      ...(Number.isFinite(m.thinkSecs) ? { thinkSecs: Math.round(m.thinkSecs! * 10) / 10 } : {}),
      ...(Array.isArray(m.pauses) ? { pauses: m.pauses.filter((x) => Number.isFinite(x)).slice(0, 50) } : {}),
    }));
}

/**
 * STAR-R: the shape of a strong example answer, plus Reflection (owner,
 * 2026-10-17) — what the candidate learned or would do differently, so an
 * answer shows judgement and not only an outcome. Reviewed per example, never
 * scored: the level ladder above stays the measure of evidence.
 */
export const STAR_PARTS = ["situation", "task", "action", "result", "reflection"] as const;
export type StarPart = (typeof STAR_PARTS)[number];
/** Each part: the candidate's own words for it, or null when they never said it. */
export type Star = Record<StarPart, string | null>;

const starQuote = (part: string) =>
  z
    .string()
    .nullable()
    .describe(`The candidate's own words that give the ${part} of this example, at most about 25 words, copied as said; null if they never said it`);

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
  star: z
    .object({
      situation: starQuote("situation (the context)"),
      task: starQuote("task (their goal or responsibility in it)"),
      action: starQuote("action (what THEY personally did)"),
      result: starQuote("result (the outcome)"),
      reflection: starQuote("reflection (what they learned, or would do differently)"),
    })
    .nullable()
    .describe("The STAR-R parts of the example they gave for this requirement; null if they gave no example"),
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
  /** True when that quote is something said in a coach call, not CV text. */
  cvQuoteSaid?: boolean;
  /**
   * The example's STAR-R parts, each checked against the candidate's own
   * words. Only for an answer that described something (level 2 or 3);
   * absent on debriefs scored before it existed.
   */
  star?: Star;
};

export type Debrief = {
  findings: ValidatedFinding[];
  /** How it was said, counted in code. Absent on debriefs scored before it existed. */
  delivery?: Delivery;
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
  /** The model's findings; `star` may be absent (older callers, fixtures). */
  raw: Array<Omit<SpokenFinding, "star"> & { star?: SpokenFinding["star"] }>;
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

  const firstById = new Map<string, (typeof args.raw)[number]>();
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
      // Prefer the CV's own words; a ticked coach-call statement also counts
      // toward the level, but must never be shown as "your CV says".
      const written = cv?.supporting.find((x) => x.atomId !== "CALL");
      const said = cv?.supporting.find((x) => x.atomId === "CALL");
      const cvQuote = (written ?? said)?.quote ?? null;
      const cvQuoteSaid = !written && Boolean(said);
      const f = firstById.get(id);
      if (!f) {
        return {
          requirementId: id, requirement: req.text, covered: false, spokenLevel: 0, cvLevel,
          turnId: null, quote: null, t: null,
          missing: "The interview did not get to this.", comparison: null, cvQuote, cvQuoteSaid,
        };
      }

      let level = f.level;
      let quote = f.quote?.trim() || null;
      let turnId = f.turnId?.trim().toUpperCase() || null;

      if (quote) {
        if (!isSpokenGrounded(quote, userText)) {
          flags.push(`${id}: quote is not in anything the candidate said (it may be the interviewer's words), removed — "${quote.slice(0, 100)}"`);
          quote = null;
          turnId = null;
        } else {
          const cited = turnId ? byTurn.get(turnId) : undefined;
          if (!cited || cited.turn.role !== "user" || !isSpokenGrounded(quote, cited.turn.text)) {
            // The words are real but the citation is wrong: find the turn
            // they actually came from, so the timestamp shown is true.
            const real = userTurns.find((t) => isSpokenGrounded(quote!, t.text));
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

      // STAR-R parts are quotes too, so they get the same check: a part the
      // candidate never said is removed, never shown as said.
      let star: Star | undefined;
      if (level >= 2 && f.star) {
        star = Object.fromEntries(
          STAR_PARTS.map((part) => {
            const q = f.star![part]?.trim() || null;
            if (q && !isSpokenGrounded(q, userText)) {
              flags.push(`${id}: STAR-R ${part} is not in anything the candidate said, removed — "${q.slice(0, 100)}"`);
              return [part, null];
            }
            return [part, q];
          }),
        ) as Star;
        if (level === 3 && (!star.action || !star.result)) {
          flags.push(`${id}: level 3 without a quoted ${!star.action ? "action" : "result"} — check the level`);
        }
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
        cvQuoteSaid,
        ...(star ? { star } : {}),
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

// ------------------------------------------------------------------ delivery

/**
 * How the answers were delivered, counted rather than judged: fillers,
 * restarts and length per answer. A coach asked "do I say um too much?"
 * should answer from a count, not an impression.
 *
 * A turn's duration runs from when the floor passed to the user to when their
 * words arrived, so it includes thinking time — it is "how long the answer
 * took", which is what an interviewer experiences.
 */
export type AnswerDelivery = {
  turnId: string;
  t: number;
  words: number;
  /** Seconds, or null on a transcript without end times. */
  seconds: number | null;
  fillers: number;
  /** Filler phrases ("you know", "I mean", "basically"…), counted apart from um/uh. */
  phrases: number;
  restarts: number;
  /** Seconds before the voice started, or null when not measured (mic level, approximate). */
  thinkSecs: number | null;
  /** Mid-answer silences of LONG_PAUSE_SECS or more. */
  longPauses: number;
  longestPause: number | null;
};

export type Delivery = {
  answers: AnswerDelivery[];
  /** Fillers per 100 words, across every substantive answer. */
  fillersPer100: number;
  /** Filler phrases per 100 words. */
  phrasesPer100: number;
  restarts: number;
  /** Substantive answers longer than LONG_ANSWER_SECONDS. */
  long: string[];
  /** Median seconds before starting to answer, or null when not measured. */
  medianThink: number | null;
  /** Mid-answer silences of LONG_PAUSE_SECS or more, across all answers. */
  longPauses: number;
};

/** Past this, most interviewers have stopped taking notes. */
export const LONG_ANSWER_SECONDS = 120;
/** A mid-answer silence this long is noticeable to the listener. */
export const LONG_PAUSE_SECS = 3;
/** Replies shorter than this ("Yes.", "Sorry, can you repeat that?") are not answers. */
const SUBSTANTIVE_WORDS = 25;

const FILLER_WORD = new RegExp(`^(?:${FILLERS.join("|")})$`);
/**
 * Verbal tics that pad an answer. "Like" is left out on purpose: it is far too
 * often a real word ("a product like Stripe") to count without understanding.
 */
const FILLER_PHRASES = /\b(?:you know|i mean|sort of|kind of|basically|i guess|i'?ll say|i would say|so yeah|yeah so)\b/gi;

export function answerDelivery(turn: Turn): AnswerDelivery {
  const tokens = turn.text.toLowerCase().split(/\s+/).filter(Boolean);
  let fillers = 0;
  let restarts = 0;
  let prev = "";
  for (const raw of tokens) {
    const bare = raw.replace(/[^\p{L}\p{N}'-]/gu, "");
    if (!bare) continue;
    if (FILLER_WORD.test(bare)) {
      fillers++;
      continue;
    }
    // "c-" (a word cut off) or "the, the" (a word said again): a restart.
    if (/^\p{L}{1,4}-$/u.test(bare) || bare === prev) restarts++;
    prev = bare;
  }
  const long = (turn.pauses ?? []).filter((p) => p >= LONG_PAUSE_SECS);
  return {
    turnId: turn.id,
    t: turn.t,
    words: tokens.length,
    seconds: turn.end !== undefined ? Math.max(0, turn.end - turn.t) : null,
    fillers,
    phrases: (turn.text.match(FILLER_PHRASES) ?? []).length,
    restarts,
    thinkSecs: turn.thinkSecs ?? null,
    longPauses: long.length,
    longestPause: turn.pauses?.length ? Math.max(...turn.pauses) : null,
  };
}

export function delivery(turns: Turn[]): Delivery {
  const answers = turns
    .filter((t) => t.role === "user")
    .map(answerDelivery)
    .filter((a) => a.words >= SUBSTANTIVE_WORDS);
  const words = answers.reduce((n, a) => n + a.words, 0);
  const per100 = (n: number) => (words ? Math.round((n / words) * 1000) / 10 : 0);
  const thinks = answers.map((a) => a.thinkSecs).filter((x): x is number => x !== null).sort((a, b) => a - b);
  const mid = Math.floor(thinks.length / 2);
  return {
    answers,
    fillersPer100: per100(answers.reduce((n, a) => n + a.fillers, 0)),
    phrasesPer100: per100(answers.reduce((n, a) => n + a.phrases, 0)),
    restarts: answers.reduce((n, a) => n + a.restarts, 0),
    long: answers.filter((a) => (a.seconds ?? 0) > LONG_ANSWER_SECONDS).map((a) => a.turnId),
    medianThink: thinks.length ? (thinks.length % 2 ? thinks[mid]! : (thinks[mid - 1]! + thinks[mid]!) / 2) : null,
    longPauses: answers.reduce((n, a) => n + a.longPauses, 0),
  };
}
