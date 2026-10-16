import { EVAL_KINDS, anyRunning, listRuns, startRun, type EvalKind } from "@/lib/store/evalRuns";
import { keptFor, owner } from "@/lib/evals/owner";
import { sessions } from "@/lib/evals/free";
import { evalReads, rescoreDebriefs } from "@/lib/evals/paid";
import { runAgentTests } from "@/lib/evals/agentTests";
import { reviewSession } from "@/lib/evals/review";

/**
 * Start or list eval runs — the ones that cost money (src/lib/evals/paid.ts,
 * agentTests.ts, review.ts). Owner only: everyone else gets 404, like the
 * other flag-gated routes. Each POST is one deliberate click on the admin
 * page, which is what authorises its spend; nothing here runs on its own.
 */
export async function GET() {
  const user = await owner();
  if (!user) return Response.json({ ok: false, message: "not found" }, { status: 404 });
  return Response.json({ ok: true, runs: listRuns(user.id) });
}

export async function POST(request: Request) {
  const user = await owner();
  if (!user) return Response.json({ ok: false, message: "not found" }, { status: 404 });
  let body: { kind?: string; target?: string; repeat?: number };
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, message: "expected JSON" }, { status: 400 });
  }
  const kind = body.kind as EvalKind;
  if (!EVAL_KINDS.includes(kind)) return Response.json({ ok: false, message: "unknown eval" }, { status: 400 });
  const target = typeof body.target === "string" ? body.target.slice(0, 200) : null;
  // One at a time per kind and target: a double click must not pay twice.
  if (anyRunning(user.id, kind, target)) {
    return Response.json({ ok: false, message: "That eval is already running." }, { status: 409 });
  }

  const kept = keptFor(user.id);
  let job: () => Promise<unknown>;
  if (kind === "reads") job = () => evalReads(kept);
  else if (kind === "rescore") job = () => rescoreDebriefs(kept);
  else if (kind === "agent_tests") job = () => runAgentTests({ repeat: Number(body.repeat) || 1 });
  else {
    const session = sessions(kept).find((s) => s.ref === target);
    if (!session) return Response.json({ ok: false, message: "No such session." }, { status: 404 });
    job = () => reviewSession(session);
  }
  const id = startRun(user.id, kind, target, job);
  return Response.json({ ok: true, id });
}
