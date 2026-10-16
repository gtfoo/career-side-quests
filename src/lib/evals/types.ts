import type { Debrief, Turn } from "@/lib/pipeline/debrief";
import type { Assessment, JobTarget } from "@/lib/schema";
import type { HumanLabels } from "./metrics";

/**
 * Owner-mode records as the evals read them, whether from the database (the
 * admin page) or from the JSON export (the scripts). Each record may carry a
 * _stamp: which build and agent configs produced it.
 */
export type Stamp = { build: string; agents: Record<string, string>; at: string };

export type KeptRead = {
  ref: string;
  created_at: string;
  payload: {
    result: { mode?: string; target: JobTarget; assessment: Assessment; capturedAt: string; previous?: Record<string, number>; models?: Record<string, string> };
    docs: Array<{ filename: string; text: string }>;
    snapshot: { title: string | null; locations: string[]; fidelity: string; text: string; capturedAt: string } | null;
    notes?: string;
    _stamp?: Stamp;
  };
};
export type KeptInterview = {
  ref: string;
  created_at?: string;
  payload: { readKey: string; askedIds: string[]; turns: Turn[]; endedAt: string; role?: string; company?: string | null; conversationId?: string | null; _stamp?: Stamp };
};
export type CallCaption = { role: "user" | "agent"; text: string; at: number; afterText?: number; afterVoice?: number };
export type KeptCall = {
  ref: string;
  created_at?: string;
  payload: { mode: string; captions: CallCaption[]; interviewEndedAt?: string; readKey?: string; conversationId?: string | null; _stamp?: Stamp };
};

export type Kept = {
  reads: KeptRead[];
  interviews: KeptInterview[];
  debriefs: Map<string, Debrief & { _stamp?: Stamp }>;
  labels: Map<string, HumanLabels>;
  calls: KeptCall[];
};

export type RawRecord = { kind: string; ref: string; created_at: string; payload: unknown };

export function indexKept(records: RawRecord[]): Kept {
  const of = (k: string) => records.filter((r) => r.kind === k);
  return {
    reads: of("read") as unknown as KeptRead[],
    interviews: of("interview") as unknown as KeptInterview[],
    debriefs: new Map(of("debrief").map((r) => [r.ref, r.payload as Debrief])),
    labels: new Map(of("label").map((r) => [r.ref, (r.payload as { levels: HumanLabels }).levels])),
    calls: of("call") as unknown as KeptCall[],
  };
}

/**
 * When a read ran: the time in its ref ("<readKey>|<ISO time>"), set by the
 * browser as the read finished. Not created_at, which is when the server
 * stored it and can be later.
 */
const ranAt = (r: KeptRead) => r.ref.slice(r.ref.lastIndexOf("|") + 1);

/** The read an interview was held against: same read key, the latest one that ran before it ended. */
export function readFor(kept: Kept, interview: KeptInterview): KeptRead | undefined {
  return kept.reads
    .filter((r) => r.ref.startsWith(`${interview.payload.readKey}|`) && ranAt(r) <= interview.payload.endedAt)
    .sort((a, b) => ranAt(a).localeCompare(ranAt(b)))
    .at(-1);
}
