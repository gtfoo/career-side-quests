import { currentUser } from "@/auth";
import { stamp } from "@/lib/evals/version";
import { KEPT_KINDS, KEPT_MAX_BYTES, deleteKept, keepsDataFor, listKept, putKept, type KeptKind } from "@/lib/store/kept";

/**
 * Owner mode (src/lib/store/kept.ts). Every method answers "not keeping" for
 * an account not on the allowlist, so the client can call it unconditionally
 * and nothing is stored for anyone else.
 *
 *   GET            → { keeping }
 *   GET ?export=1  → every kept record, as a JSON download
 *   POST           → { kind, ref, payload } stored (replaces the same kind+ref)
 *   DELETE         → everything kept for this account removed
 */
async function owner() {
  const user = await currentUser();
  return user && keepsDataFor(user.email) ? user : null;
}

export async function GET(request: Request) {
  const user = await owner();
  if (!new URL(request.url).searchParams.has("export")) {
    return Response.json({ keeping: Boolean(user) });
  }
  if (!user) return Response.json({ ok: false, message: "not found" }, { status: 404 });
  return new Response(JSON.stringify({ exportedAt: new Date().toISOString(), records: listKept(user.id) }, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="kept-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "no-store",
    },
  });
}

export async function POST(request: Request) {
  const user = await owner();
  if (!user) return Response.json({ ok: true, kept: false });
  const raw = await request.text();
  if (raw.length > KEPT_MAX_BYTES) {
    return Response.json({ ok: false, message: "record too large" }, { status: 413 });
  }
  let body: { kind?: string; ref?: string; payload?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return Response.json({ ok: false, message: "expected JSON" }, { status: 400 });
  }
  if (!KEPT_KINDS.includes(body.kind as KeptKind) || typeof body.ref !== "string" || !body.ref || body.payload === undefined) {
    return Response.json({ ok: false, message: "expected { kind, ref, payload }" }, { status: 400 });
  }
  // Stamped here, not by the client: which build and agent configs produced
  // this record is what lets an eval attribute a change to a prompt.
  const payload =
    body.payload && typeof body.payload === "object" && !Array.isArray(body.payload)
      ? { ...(body.payload as object), _stamp: stamp() }
      : body.payload;
  putKept(user.id, body.kind as KeptKind, body.ref.slice(0, 200), payload);
  return Response.json({ ok: true, kept: true });
}

export async function DELETE() {
  const user = await owner();
  if (!user) return Response.json({ ok: true, deleted: 0 });
  return Response.json({ ok: true, deleted: deleteKept(user.id) });
}
