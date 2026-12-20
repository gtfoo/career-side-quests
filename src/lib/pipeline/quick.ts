import { z } from "zod";
import { generate, streamElements } from "@/lib/llm";
import type { PostingSnapshot } from "@/lib/ingest/posting";
import type { SourceDoc } from "@/lib/ingest/resume";
import {
  JobTarget,
  Level,
  type Requirement,
  type RequirementMatch,
} from "@/lib/schema";
import {
  finishAssessment,
  type ReadEvent,
  type ReadResult,
} from "./assess";
import { JD_SYSTEM } from "./extract";
import { MATCH_SYSTEM } from "./match";
import { isGrounded } from "./validate";

/**
 * The quick read: an answer in well under a minute instead of ~6.
 *
 * The detailed read is four or five reasoning calls in a row — extract the
 * posting and the CV, score one requirement alone to warm the cache, then the
 * rest four at a time, then retry anything whose quotes failed. This is two:
 *
 *   1. Requirements from the posting, on a fast model. Still never shown the
 *      CV, so the bar cannot bend toward what the candidate happens to have.
 *   2. Every requirement scored in ONE streamed call, straight against the CV
 *      text. There is no separate CV extraction — the biggest single cost in
 *      the detailed read — and each requirement reaches the screen as soon as
 *      the model finishes writing it.
 *
 * What it gives up, stated rather than implied:
 *
 *  - Depth. One low-effort pass judges every requirement, so the halo,
 *    position and squeezed-counter-evidence risks described on matchBatch()
 *    all apply. Expect somewhat more generous levels than the detailed read.
 *  - The evidence profile. Nothing is extracted or classified, so side quests
 *    (which build on the profile) need the detailed read.
 *  - Retries. A quote that is not in the source is REMOVED and flagged rather
 *    than regenerated, and a level left with no grounded quote drops to 0.
 *    That is stricter than the detailed read, which keeps a flagged quote.
 *
 * What it keeps: every quote checked against its source, the score computed in
 * TypeScript, the eligibility gate, and privacy routing — the CV only reaches
 * providers that do not train on input.
 */

// ------------------------------------------------------------------ schemas

/** One requirement's score. Like RequirementMatch, minus evidence-atom ids. */
export const QuickMatch = z.object({
  requirementId: z.string(),
  level: Level,
  supporting: z
    .array(
      z.object({
        quote: z
          .string()
          .describe("Verbatim span from the candidate's material"),
      }),
    )
    .max(3),
  counter: z
    .array(
      z.object({
        observation: z.string(),
        quote: z.string().nullable(),
      }),
    )
    .max(2),
  reasoning: z
    .string()
    .describe("One or two sentences, addressed to the candidate"),
  confidence: z.enum(["low", "medium", "high"]),
});
export type QuickMatch = z.infer<typeof QuickMatch>;

const WorkAuth = z.object({
  statements: z
    .array(z.string())
    .describe(
      "Verbatim spans stating citizenship, residency, visa or work permit",
    ),
});

/** Shown in place of an atom id: quick evidence is quoted from the CV directly. */
export const QUICK_SOURCE = "CV";

/**
 * The source label for evidence the user gave out loud in a coach call and
 * ticked to keep. Kept separate from the CV on purpose: "you said this, it is
 * not on your CV" is itself the most useful advice the app gives.
 */
export const SPOKEN_SOURCE = "CALL";

// --------------------------------------------------------- pure validation

export type Flag = { stage: string; problem: string };

/**
 * Keep only what is actually in the posting. A requirement whose quote cannot
 * be found is dropped, not trusted — it would otherwise score the candidate
 * against a bar the posting never set.
 */
export function groundRequirements(
  target: JobTarget,
  jdText: string,
): { target: JobTarget; flags: Flag[] } {
  const flags: Flag[] = [];
  const seen = new Set<string>();
  const requirements = target.requirements.filter((r) => {
    if (seen.has(r.id)) {
      flags.push({ stage: "job description", problem: `${r.id}: duplicate id, dropped` });
      return false;
    }
    seen.add(r.id);
    if (!isGrounded(r.quote, jdText)) {
      flags.push({
        stage: "job description",
        problem: `${r.id}: quote not found in the posting, requirement dropped — "${r.quote.slice(0, 120)}"`,
      });
      return false;
    }
    return true;
  });
  return { target: { ...target, requirements }, flags };
}

/**
 * Check one streamed score against the CV, and repair rather than retry:
 *
 *  - a supporting quote not in the source is removed;
 *  - a counter quote not in the source becomes null (the observation stays —
 *    counter-evidence is often about something absent, which has no quote);
 *  - a level above 0 with no grounded supporting quote left drops to 0, because
 *    a level the CV cannot be shown to support is not evidence.
 *
 * Returns null for an id that was not asked about.
 */
export function groundQuickMatch(
  m: QuickMatch,
  source: string,
  known: Set<string>,
  /** What the user said in calls, if any — quotes found only there are labelled as spoken. */
  spokenText?: string,
): { match: RequirementMatch; flags: Flag[] } | null {
  if (!known.has(m.requirementId)) return null;
  const flags: Flag[] = [];
  const stage = `requirement ${m.requirementId}`;

  const supporting = m.supporting.filter((s) => {
    if (isGrounded(s.quote, source)) return true;
    flags.push({
      stage,
      problem: `supporting quote not found in your material, removed — "${s.quote.slice(0, 120)}"`,
    });
    return false;
  });

  const counter = m.counter.map((c) => {
    if (!c.quote || isGrounded(c.quote, source)) return c;
    flags.push({
      stage,
      problem: `counter quote not found in your material, removed — "${c.quote.slice(0, 120)}"`,
    });
    return { ...c, quote: null };
  });

  let level = m.level;
  let reasoning = m.reasoning;
  if (level > 0 && supporting.length === 0) {
    flags.push({
      stage,
      problem: `level ${level} had no quote that could be found in your material, lowered to 0`,
    });
    level = 0;
    reasoning = `${reasoning} (Scored 0: the evidence quoted for this could not be found in your material, so it is not counted.)`;
  }

  return {
    match: {
      requirementId: m.requirementId,
      level,
      supporting: supporting.map((s) => ({
        atomId:
          spokenText && isGrounded(s.quote, spokenText) && !isGrounded(s.quote, source.replace(spokenText, ""))
            ? SPOKEN_SOURCE
            : QUICK_SOURCE,
        quote: s.quote,
      })),
      counter,
      reasoning,
      confidence: m.confidence,
    },
    flags,
  };
}

/** The score for a requirement the model never returned. Same rule as matchBatch. */
export function unscored(r: Requirement): RequirementMatch {
  return {
    requirementId: r.id,
    level: 0,
    supporting: [],
    counter: [],
    reasoning: "This requirement was not scored. Treating it as unevidenced.",
    confidence: "low",
  };
}

// ------------------------------------------------------------------ prompts

/** The user's ticked call statements, one per line, as an evidence source. */
export function spokenBlock(spoken: string[] | undefined): string {
  return (spoken ?? []).map((s) => s.trim()).filter(Boolean).join("\n");
}

function candidateCorpus(docs: SourceDoc[], notes?: string, spoken?: string): string {
  const corpus = docs.map((d) => `### source: ${d.id}\n${d.text}`).join("\n\n");
  // Things the user typed about themselves are evidence too.
  const withNotes = notes?.trim() ? `${corpus}\n\n### source: notes\n${notes}` : corpus;
  // And things they said in a coach call and chose to keep — labelled as
  // spoken so a quote from here is never presented as being on the CV.
  return spoken ? `${withNotes}\n\n### source: said in the coach call\n${spoken}` : withNotes;
}

const QUICK_MATCH_SYSTEM = [
  MATCH_SYSTEM,
  "",
  "## This pass",
  "",
  "You are scoring SEVERAL requirements in one pass, straight from the",
  "candidate's raw material. Judge each one on its own evidence. Do NOT let a",
  "strong showing on one requirement lift another, and do not spread levels to",
  "look balanced — it is normal and correct for a candidate to be a 3 on most",
  "and a 0 on one.",
  "",
  "There are no evidence ids in this pass: quote the candidate's material",
  "directly. A level above 0 MUST carry at least one supporting quote; a level",
  "with no quote is discarded and scored 0.",
  "",
  "A source headed 'said in the coach call' is the candidate's own words from",
  "a conversation, not their CV. It counts as evidence, judged by the same",
  "steps: a specific, named example is still what earns the top level, and a",
  "bare claim is still a claim.",
].join("\n");

// ------------------------------------------------------------------ the run

export async function runQuickRead(args: {
  snapshot: PostingSnapshot;
  docs: SourceDoc[];
  notes?: string;
  /**
   * Requirements from an earlier read of the same posting. Re-scoring against
   * them, instead of extracting the posting again, is what makes a re-check
   * comparable: a fresh extraction can split or phrase the bar differently,
   * and the score would move for reasons that have nothing to do with the
   * candidate. Also one model call fewer.
   */
  target?: JobTarget;
  /** Statements from coach calls the user ticked to keep. */
  spoken?: string[];
  sameFunction?: boolean;
  sameIndustry?: boolean;
  emit?: (e: ReadEvent) => void;
}): Promise<ReadResult> {
  const { snapshot, docs, notes } = args;
  const emit = args.emit ?? (() => {});
  const models: Record<string, string> = {};
  const flags: Flag[] = [];
  const spokenText = spokenBlock(args.spoken);
  const candidateSource = candidateCorpus(docs, notes, spokenText || undefined);

  // 1. The bar, from the posting alone — or the bar already agreed, on a
  // re-check. A reused target was grounded when it was first extracted; it is
  // grounded again here because it arrives from the browser.
  let target: JobTarget;
  if (args.target) {
    const grounded = groundRequirements(args.target, snapshot.text);
    flags.push(...grounded.flags);
    target = grounded.target;
  } else {
    const jd = await generate({
      stage: "quick_jd",
      schema: JobTarget,
      system: JD_SYSTEM,
      prompt: ["Job description:", "---", snapshot.text, "---"].join("\n"),
    });
    models.extract_jd = jd.modelSpec;
    const grounded = groundRequirements(jd.object, snapshot.text);
    flags.push(...grounded.flags);
    target = grounded.target;
  }
  emit({ type: "requirements", target, mode: "quick" });

  const scoredReqs = target.requirements.filter((r) => r.kind !== "eligibility");
  const known = new Set(scoredReqs.map((r) => r.id));

  // Work authorisation only matters when the posting gates on location, so it
  // is only asked for then — and alongside the scoring, not after it.
  const needsAuth =
    target.locations.length > 0 &&
    target.requirements.some((r) => r.kind === "eligibility");
  const authP: Promise<string[]> = needsAuth
    ? generate({
        stage: "quick_auth",
        schema: WorkAuth,
        system:
          "Copy, character for character, every statement in the candidate's material about citizenship, permanent residency, visas or work permits. Return an empty list if there are none. Do not infer from names, schools or employers.",
        prompt: ["Candidate materials:", "---", candidateSource, "---"].join("\n"),
      }).then((r) => {
        models.extract_auth = r.modelSpec;
        return r.object.statements.filter((s) => isGrounded(s, candidateSource));
      })
    : Promise.resolve([]);
  // Attached now so a failure here cannot surface as an unhandled rejection
  // while the scoring is still streaming; it is re-raised below.
  authP.catch(() => {});

  // 2. Every requirement, one streamed call.
  const byId = new Map<string, RequirementMatch>();
  if (scoredReqs.length) {
    for await (const raw of streamElements({
      stage: "quick_match",
      element: QuickMatch,
      system: [
        QUICK_MATCH_SYSTEM,
        "",
        `Role: ${target.title}${target.company ? ` at ${target.company}` : ""}`,
        "",
        "Candidate material:",
        "---",
        candidateSource,
        "---",
      ].join("\n"),
      prompt: [
        "Score each of these requirements. Return one entry per requirement, in",
        "this order, with its requirementId echoed exactly.",
        "",
        ...scoredReqs.map(
          (r) =>
            `${r.id} (${r.kind}, ${r.mustHave ? "required" : "preferred"}): ${r.text}\n   posting says: "${r.quote}"`,
        ),
      ].join("\n"),
      onModel: (spec) => {
        models.match = spec;
      },
    })) {
      if (byId.has(raw.requirementId)) continue; // first answer wins
      const g = groundQuickMatch(raw, candidateSource, known, spokenText || undefined);
      if (!g) {
        flags.push({
          stage: "scoring",
          problem: `scored an unknown requirement "${raw.requirementId}", ignored`,
        });
        continue;
      }
      flags.push(...g.flags);
      byId.set(g.match.requirementId, g.match);
      emit({ type: "match", match: g.match });
    }
  }

  // A dropped requirement scores 0 rather than vanishing: a missing row would
  // silently shrink the denominator and inflate the percentage.
  const matches = scoredReqs.map((r) => {
    const m = byId.get(r.id);
    if (m) return m;
    flags.push({ stage: `requirement ${r.id}`, problem: "missing from the scoring pass" });
    const u = unscored(r);
    emit({ type: "match", match: u });
    return u;
  });

  const workAuth = await authP;

  return {
    mode: "quick",
    target,
    assessment: finishAssessment({
      target,
      matches,
      workAuth,
      sameFunction: args.sameFunction,
      sameIndustry: args.sameIndustry,
    }),
    models,
    flags,
    fidelity: snapshot.fidelity,
    capturedAt: snapshot.capturedAt,
    candidateText: candidateSource,
    jdText: snapshot.text,
  };
}
