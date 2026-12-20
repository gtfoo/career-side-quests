/**
 * Runs once when the server starts.
 *
 * Two jobs:
 *
 * - Publish the user-count file, which is otherwise only refreshed on sign-in,
 *   so an app nobody signs into after a deploy would show a stale count — or
 *   none on a fresh box — on gtfoo.com/admin.
 *
 * - Run the retention sweep, now and every few hours. Users are told saved
 *   reads expire after 180 days; until this existed nothing deleted them, and
 *   the rows outlived the promise in the database and its weekly backups. At
 *   startup alone would not do: a server that runs for months between deploys
 *   would keep them for months too.
 *
 * The `nodejs` guard matters: this module is also loaded in the edge runtime,
 * where better-sqlite3 does not exist and importing it throws.
 */
const SWEEP_EVERY_MS = 6 * 60 * 60 * 1000;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  // Imported lazily rather than at module scope so the edge runtime never
  // evaluates the native addon behind it.
  const { reportUserCounts } = await import("@/auth");
  reportUserCounts();

  const { sweepExpired } = await import("@/lib/store/db");
  const sweep = () => {
    try {
      const n = sweepExpired();
      // Counts only: nothing here may name a person.
      if (n.reads || n.tokens) {
        console.info(`[retention] removed ${n.reads} expired reads, ${n.tokens} expired sign-in links`);
      }
    } catch {
      // No database yet, or it is locked for a moment. The next run catches up;
      // a failed sweep must never take the server down with it.
    }
  };
  sweep();

  // One timer per process, even if register() runs twice (dev reloads).
  const g = globalThis as { __retentionSweep?: ReturnType<typeof setInterval> };
  if (!g.__retentionSweep) {
    g.__retentionSweep = setInterval(sweep, SWEEP_EVERY_MS);
    // unref: a pending sweep must never be the thing keeping a process alive.
    g.__retentionSweep.unref?.();
  }
}
