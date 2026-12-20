import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import { RETENTION_DAYS } from "./retention";

/**
 * The one SQLite connection, and the schema it owns.
 *
 * SQLite rather than a server database because the droplet is RAM-bound —
 * ~490MB free across three Next apps — and this runs in-process with no daemon.
 * carpark-sg already proves the same dependency compiles and runs there.
 *
 * What is deliberately NOT stored: uploaded files, full CV text, and provider
 * access tokens. Identity is all the app needs, and the quotes it keeps are
 * only those required to render a citation. See AGENTS.md.
 */

/**
 * Resolved lazily, NOT at module load.
 *
 * As a module-level const this silently ignored any later DB_PATH change,
 * because the import ran first — so the test suite pointed at a scratch file
 * and wrote to the real development database anyway. The tests passed; they
 * were simply testing the wrong file.
 */
function dbPath(): string {
  return process.env.DB_PATH ?? join(process.cwd(), "data", "app.db");
}

let db: Database.Database | null = null;

export function getDb(): Database.Database {
  if (db) return db;

  const path = dbPath();
  mkdirSync(dirname(path), { recursive: true });
  db = new Database(path);

  // WAL lets reads proceed during a write, which matters on one small box
  // where a build or a slow read should not block the login flow.
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id            TEXT PRIMARY KEY,
      email         TEXT UNIQUE,
      name          TEXT,
      image         TEXT,
      email_verified TEXT,
      -- Bumping this invalidates every existing JWT for the user, which is how
      -- "sign out everywhere" works without storing sessions server-side.
      token_version INTEGER NOT NULL DEFAULT 0,
      created_at    TEXT NOT NULL,
      last_seen_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts (
      user_id            TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider           TEXT NOT NULL,
      provider_account_id TEXT NOT NULL,
      type               TEXT NOT NULL,
      PRIMARY KEY (provider, provider_account_id)
    );

    -- Passkeys. The public key is stored; the private key never leaves the
    -- user's device, which is the whole point of the mechanism.
    CREATE TABLE IF NOT EXISTS authenticators (
      credential_id           TEXT PRIMARY KEY,
      user_id                 TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider_account_id     TEXT NOT NULL,
      credential_public_key   TEXT NOT NULL,
      counter                 INTEGER NOT NULL,
      credential_device_type  TEXT NOT NULL,
      credential_backed_up    INTEGER NOT NULL,
      transports              TEXT,
      created_at              TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS authenticators_by_user ON authenticators(user_id);

    -- Magic-link tokens. Single use, short lived, and deleted on use.
    CREATE TABLE IF NOT EXISTS verification_tokens (
      identifier TEXT NOT NULL,
      token      TEXT NOT NULL,
      expires    TEXT NOT NULL,
      PRIMARY KEY (identifier, token)
    );

    CREATE TABLE IF NOT EXISTS reads (
      id             TEXT PRIMARY KEY,
      user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at     TEXT NOT NULL,
      expires_at     TEXT NOT NULL,
      title          TEXT,
      verdict        TEXT,
      carries_over   INTEGER,
      target_json    TEXT NOT NULL,
      assessment_json TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reads_by_user ON reads(user_id, created_at DESC);

    -- Owner-mode records (src/lib/store/kept.ts): reads with their CV text,
    -- interview transcripts, debriefs, call transcripts. Only ever written
    -- for an account listed in KEEP_DATA_FOR. One row per (user, kind, ref),
    -- so re-sending the same record replaces it.
    CREATE TABLE IF NOT EXISTS kept (
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind         TEXT NOT NULL,
      ref          TEXT NOT NULL,
      created_at   TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      PRIMARY KEY (user_id, kind, ref)
    );

    -- Eval runs started from the admin page (src/lib/store/evalRuns.ts): the
    -- ones that cost money, so each is a deliberate click, kept with its
    -- report. Free evals are computed on the fly and never stored.
    CREATE TABLE IF NOT EXISTS eval_runs (
      id           TEXT PRIMARY KEY,
      user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind         TEXT NOT NULL,
      target       TEXT,
      status       TEXT NOT NULL,
      created_at   TEXT NOT NULL,
      finished_at  TEXT,
      result_json  TEXT,
      error        TEXT
    );
    CREATE INDEX IF NOT EXISTS eval_runs_by_user ON eval_runs(user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS quest_progress (
      read_id      TEXT NOT NULL REFERENCES reads(id) ON DELETE CASCADE,
      milestone_id TEXT NOT NULL,
      done_at      TEXT NOT NULL,
      PRIMARY KEY (read_id, milestone_id)
    );
  `);

  return db;
}

/** Test hook: point at a scratch file and start clean. */
export function _resetForTests(path: string): void {
  db = null;
  process.env.DB_PATH = path;
}

// ------------------------------------------------------------------- users

export type UserRow = {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  token_version: number;
};

/**
 * The token version, or null when the user is gone.
 *
 * The distinction matters: null means the account was deleted, a number that
 * no longer matches means every session was revoked. Both invalidate a JWT, but
 * collapsing them into 0 would let a deleted account's token keep working.
 */
export function tokenVersion(id: string): number | null {
  const row = getDb()
    .prepare(`SELECT token_version FROM users WHERE id = ?`)
    .get(id) as { token_version: number } | undefined;
  return row ? row.token_version : null;
}

export function getUserById(id: string): UserRow | undefined {
  return getDb()
    .prepare(
      `SELECT id, email, name, image, token_version FROM users WHERE id = ?`,
    )
    .get(id) as UserRow | undefined;
}

export function touchUser(id: string): void {
  getDb()
    .prepare(`UPDATE users SET last_seen_at = ? WHERE id = ?`)
    .run(new Date().toISOString(), id);
}

/**
 * Aggregate counts for `gtfoo.com/admin`. Counts only: no ids, no emails, no
 * per-person timestamps ever leave this function — see `src/lib/report.ts`.
 *
 * `passkeyOffered` is passed in rather than inferred from the tables, and that
 * distinction is the whole point. The contract's rule is that `null` means
 * *this app does not offer that method* and `0` means *it does and nobody has
 * used it* — so the answer depends on the RUNTIME config, not on whether an
 * `authenticators` table happens to exist. Passkeys here are behind
 * `AUTH_PASSKEYS` and are off in production, so the honest value is null;
 * reporting 0 would advertise a sign-in method nobody can actually use.
 */
export function userCounts(passkeyOffered: boolean): {
  total: number;
  magic_link: number | null;
  passkey: number | null;
  active_30d: number | null;
} {
  const db = getDb();
  const n = (sql: string, ...args: unknown[]) =>
    (db.prepare(sql).get(...args) as { n: number }).n;

  const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();

  return {
    // "Completed sign-in at least once" — a row only exists here after a link
    // was actually redeemed, so this needs no extra condition.
    total: n(`SELECT count(*) AS n FROM users`),
    // Every account here is created by redeeming a magic link; OAuth is the
    // only other path that can create one, so excluding accounts rows keeps
    // this correct if GitHub or Google is ever switched on. A user who signs
    // in by link and later links OAuth would drop out — acceptable, and worth
    // revisiting only if that path is enabled.
    magic_link: n(
      `SELECT count(*) AS n FROM users
        WHERE id NOT IN (SELECT user_id FROM accounts)`,
    ),
    passkey: passkeyOffered
      ? n(`SELECT count(DISTINCT user_id) AS n FROM authenticators`)
      : null,
    active_30d: n(`SELECT count(*) AS n FROM users WHERE last_seen_at >= ?`, cutoff),
  };
}

/** Invalidate every session for a user — the kill switch after a leak. */
export function bumpTokenVersion(id: string): void {
  getDb()
    .prepare(`UPDATE users SET token_version = token_version + 1 WHERE id = ?`)
    .run(id);
}

// ------------------------------------------------------------------- reads

/** How long a saved read lives before it expires on its own. */
export { RETENTION_DAYS };

export type SavedRead = {
  id: string;
  created_at: string;
  expires_at: string;
  title: string | null;
  verdict: string | null;
  carries_over: number | null;
};

export function saveRead(args: {
  userId: string;
  title: string | null;
  verdict: string | null;
  carriesOver: number | null;
  target: unknown;
  assessment: unknown;
}): string {
  const id = randomUUID();
  const now = new Date();
  const expires = new Date(now.getTime() + RETENTION_DAYS * 86_400_000);

  getDb()
    .prepare(
      `INSERT INTO reads
         (id, user_id, created_at, expires_at, title, verdict, carries_over,
          target_json, assessment_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      args.userId,
      now.toISOString(),
      expires.toISOString(),
      args.title,
      args.verdict,
      args.carriesOver,
      JSON.stringify(args.target),
      JSON.stringify(args.assessment),
    );
  return id;
}

export function listReads(userId: string): SavedRead[] {
  return getDb()
    .prepare(
      `SELECT id, created_at, expires_at, title, verdict, carries_over
         FROM reads WHERE user_id = ? AND expires_at > ?
        ORDER BY created_at DESC`,
    )
    .all(userId, new Date().toISOString()) as SavedRead[];
}

/**
 * Always filtered by user_id, never by id alone. A read belongs to exactly one
 * account, and an id guessed or leaked from elsewhere must not be enough to
 * fetch someone's assessment.
 */
export function getRead(
  userId: string,
  readId: string,
): { target: unknown; assessment: unknown } | undefined {
  const row = getDb()
    .prepare(
      `SELECT target_json, assessment_json FROM reads
        WHERE id = ? AND user_id = ? AND expires_at > ?`,
    )
    .get(readId, userId, new Date().toISOString()) as
    | { target_json: string; assessment_json: string }
    | undefined;
  if (!row) return undefined;
  return {
    target: JSON.parse(row.target_json),
    assessment: JSON.parse(row.assessment_json),
  };
}

/** Returns how many rows went, so a caller can tell "deleted" from "not yours". */
export function deleteRead(userId: string, readId: string): number {
  return getDb()
    .prepare(`DELETE FROM reads WHERE id = ? AND user_id = ?`)
    .run(readId, userId).changes;
}

export function deleteAllReads(userId: string): number {
  return getDb().prepare(`DELETE FROM reads WHERE user_id = ?`).run(userId)
    .changes;
}

/** Remove the account and everything cascading from it. */
/**
 * Delete an account and everything the server holds for it.
 *
 * Every table keyed on a user cascades from `users` — accounts, passkeys,
 * saved reads (and their quest progress), owner-mode `kept` rows, eval runs —
 * with foreign keys switched on at open. The one that does not is
 * `verification_tokens`, keyed on the email address rather than the id, so an
 * unredeemed sign-in link would outlive the account it belonged to. Deleted
 * here explicitly, in the same transaction so a failure leaves nothing half-done.
 *
 * This function was correct and tested for months while nothing called it, so
 * the page promising "until you delete the account" described a path no user
 * could take. The route is /data.
 */
export function deleteAccount(userId: string): void {
  const db = getDb();
  db.transaction(() => {
    const row = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as
      | { email: string | null }
      | undefined;
    if (row?.email) {
      db.prepare(`DELETE FROM verification_tokens WHERE lower(identifier) = lower(?)`).run(row.email);
    }
    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
  })();
}

/** Nightly sweep. Retention that is not enforced is not a retention policy. */
export function purgeExpired(): number {
  return getDb()
    .prepare(`DELETE FROM reads WHERE expires_at <= ?`)
    .run(new Date().toISOString()).changes;
}

/**
 * Delete sign-in links that expired unused. Each row is the email address of
 * someone who asked for a link and never clicked it — a stranger's address,
 * kept forever, for a link that stopped working after 15 minutes.
 */
export function purgeExpiredTokens(): number {
  return getDb()
    .prepare(`DELETE FROM verification_tokens WHERE expires <= ?`)
    .run(new Date().toISOString()).changes;
}

/**
 * The retention sweep the running app actually performs (src/instrumentation.ts).
 *
 * purgeExpired() existed and was tested, and nothing called it. Expired reads
 * were hidden from every query, so the page looked right, but the rows stayed
 * in the database and in every weekly backup — while users were told saved
 * reads "expire on their own after 180 days". Hiding is not expiring.
 */
export function sweepExpired(): { reads: number; tokens: number } {
  return { reads: purgeExpired(), tokens: purgeExpiredTokens() };
}
