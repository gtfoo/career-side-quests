import { getDb } from "./db";

/**
 * Owner mode: keep the personal data the rest of the app deliberately does
 * not — reads with the CV and posting text, interview transcripts, debriefs,
 * and call transcripts — for evaluation and history across devices.
 *
 * ONLY for accounts listed in KEEP_DATA_FOR (comma-separated emails, set in
 * the server's env file). Sign-in is open to anyone with an email address, so
 * "I'm the only user" is not something the code can assume: without this
 * allowlist, anyone who signed in would have their CV stored. Everyone else
 * keeps the original promise — nothing personal on the server.
 *
 * BEFORE OPENING THIS APP TO THE PUBLIC: review this. Storing CVs and
 * transcripts for other people needs consent at the point of upload,
 * retention limits, an export and delete path they can reach, and a look at
 * where the database is backed up. See TASKS.md.
 */

/** "label" is the owner's own score of an interview: the ground truth eval 2 compares against. */
export const KEPT_KINDS = ["read", "interview", "debrief", "call", "label"] as const;
export type KeptKind = (typeof KEPT_KINDS)[number];

/** Largest record accepted. A read with a long CV and posting is ~100 KB. */
export const KEPT_MAX_BYTES = 2_000_000;

export function keepsDataFor(email: string | null | undefined): boolean {
  if (!email) return false;
  const allowed = (process.env.KEEP_DATA_FOR ?? "")
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
  return allowed.includes(email.trim().toLowerCase());
}

export function putKept(userId: string, kind: KeptKind, ref: string, payload: unknown): void {
  getDb()
    .prepare(
      `INSERT INTO kept (user_id, kind, ref, created_at, payload_json)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, kind, ref)
       DO UPDATE SET payload_json = excluded.payload_json`,
    )
    .run(userId, kind, ref, new Date().toISOString(), JSON.stringify(payload));
}

export type KeptRow = { kind: KeptKind; ref: string; created_at: string; payload: unknown };

export function listKept(userId: string): KeptRow[] {
  return (
    getDb()
      .prepare(`SELECT kind, ref, created_at, payload_json FROM kept WHERE user_id = ? ORDER BY created_at`)
      .all(userId) as Array<{ kind: KeptKind; ref: string; created_at: string; payload_json: string }>
  ).map((r) => ({ kind: r.kind, ref: r.ref, created_at: r.created_at, payload: JSON.parse(r.payload_json) }));
}

export function countKept(userId: string): Record<KeptKind, number> {
  const out = Object.fromEntries(KEPT_KINDS.map((k) => [k, 0])) as Record<KeptKind, number>;
  for (const r of getDb()
    .prepare(`SELECT kind, COUNT(*) AS n FROM kept WHERE user_id = ? GROUP BY kind`)
    .all(userId) as Array<{ kind: KeptKind; n: number }>) {
    out[r.kind] = r.n;
  }
  return out;
}

export function deleteKept(userId: string): number {
  return getDb().prepare(`DELETE FROM kept WHERE user_id = ?`).run(userId).changes;
}
