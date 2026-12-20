/**
 * Send a record to owner-mode storage (src/lib/store/kept.ts). Fire and
 * forget: the server stores it only for an allowlisted account and answers
 * "not kept" for everyone else, and a failure here must never break a read or
 * a call.
 */
export function keep(kind: "read" | "interview" | "debrief" | "call" | "label", ref: string, payload: unknown): void {
  try {
    void fetch("/api/keep", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind, ref, payload }),
      keepalive: kind !== "read", // calls often end as the page navigates away
    }).catch(() => {});
  } catch {
    /* nothing to do */
  }
}
