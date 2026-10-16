import { randomUUID } from "node:crypto";
import { getDb } from "./db";

/**
 * Eval runs started from the admin page. Each runs in the background of the
 * server process and writes its result here when done; the page polls.
 *
 * A run that is still "running" long after it started was cut off — almost
 * always by a deploy restarting the service — and is reported as such rather
 * than left spinning for ever.
 */
export const EVAL_KINDS = ["reads", "rescore", "agent_tests", "review"] as const;
export type EvalKind = (typeof EVAL_KINDS)[number];

export type EvalRun = {
  id: string;
  kind: EvalKind;
  target: string | null;
  status: "running" | "done" | "failed";
  created_at: string;
  finished_at: string | null;
  result: unknown;
  error: string | null;
};

const STALE_MS = 45 * 60 * 1000;

type Row = Omit<EvalRun, "result"> & { result_json: string | null };

function fromRow(r: Row): EvalRun {
  const stale = r.status === "running" && Date.now() - Date.parse(r.created_at) > STALE_MS;
  return {
    id: r.id,
    kind: r.kind,
    target: r.target,
    status: stale ? "failed" : r.status,
    created_at: r.created_at,
    finished_at: r.finished_at,
    result: r.result_json ? JSON.parse(r.result_json) : null,
    error: stale ? "Interrupted — most likely by a deploy restarting the server. Run it again." : r.error,
  };
}

/** Start fn in the background; its return value becomes the run's result. */
export function startRun(userId: string, kind: EvalKind, target: string | null, fn: () => Promise<unknown>): string {
  const id = randomUUID();
  getDb()
    .prepare(`INSERT INTO eval_runs (id, user_id, kind, target, status, created_at) VALUES (?, ?, ?, ?, 'running', ?)`)
    .run(id, userId, kind, target, new Date().toISOString());
  const finish = (status: "done" | "failed", result: unknown, error: string | null) =>
    getDb()
      .prepare(`UPDATE eval_runs SET status = ?, finished_at = ?, result_json = ?, error = ? WHERE id = ?`)
      .run(status, new Date().toISOString(), result === undefined ? null : JSON.stringify(result), error, id);
  void fn()
    .then((r) => finish("done", r, null))
    .catch((err) => {
      console.error(`[eval ${kind}] failed`, err);
      finish("failed", undefined, err instanceof Error ? err.message.slice(0, 1000) : String(err));
    });
  return id;
}

export function listRuns(userId: string, limit = 50): EvalRun[] {
  return (
    getDb()
      .prepare(`SELECT * FROM eval_runs WHERE user_id = ? ORDER BY created_at DESC LIMIT ?`)
      .all(userId, limit) as Row[]
  ).map(fromRow);
}

export function getRun(userId: string, id: string): EvalRun | null {
  const r = getDb().prepare(`SELECT * FROM eval_runs WHERE user_id = ? AND id = ?`).get(userId, id) as Row | undefined;
  return r ? fromRow(r) : null;
}

export function anyRunning(userId: string, kind: EvalKind, target: string | null): boolean {
  return listRuns(userId, 20).some((r) => r.kind === kind && r.target === target && r.status === "running");
}
