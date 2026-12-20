import { NextResponse } from "next/server";
import { LIMITS, check, clientKey, tooMany } from "@/lib/ratelimit";
import { snapshotFromPaste, type PostingSnapshot } from "@/lib/ingest/posting";
import { fromPlainText } from "@/lib/ingest/resume";
import { runRead, type ReadEvent, type ReadMode } from "@/lib/pipeline/assess";
import { runQuickRead } from "@/lib/pipeline/quick";
import type { JobTarget } from "@/lib/schema";

/**
 * Run a read, streaming it as NDJSON — one ReadEvent per line.
 *
 * Streamed because a read takes long enough that a spinner is the worst part
 * of the product: requirements are on screen as soon as the posting is read,
 * and each level lands as it is scored.
 *
 * Takes the already-ingested snapshot and parsed documents from the client
 * rather than re-fetching: the snapshot is the thing every quote is checked
 * against, so it must be the exact text the user saw us capture.
 */
export const maxDuration = 300;

/**
 * A missing key is the most likely failure on a fresh clone, so say that
 * plainly instead of surfacing a provider SDK's internals. The spend gate is
 * default-deny, so an unconfigured install lands here first.
 * Note the hyphen: providers say "invalid x-api-key", not "invalid api key".
 */
function friendly(message: string): string {
  return /SpendBlocked|Blocked before calling a model/i.test(message)
    ? "Model calls are switched off. Set LLM_SPEND=allow in .env.local and restart the server."
    : /credit|quota|insufficient|billing|exhausted/i.test(message)
      ? "Every configured provider is out of credit or quota. Top one up, or add another provider key."
      : /api[-_ ]?key|credential|unauthor|authentication|401|403/i.test(message)
        ? "That model API key was rejected. Put a real key in .env.local and restart the server."
        : message;
}

export async function POST(request: Request) {
  // This endpoint spends model tokens on a public URL with no login. Limit
  // before parsing the body, let alone before spending.
  const rate = check(clientKey(request, "assess"), LIMITS.assess);
  if (!rate.ok) return tooMany(rate, "reads");

  const body = (await request.json()) as {
    snapshot?: PostingSnapshot;
    docs?: { id: string; text: string }[];
    notes?: string;
    mode?: ReadMode;
    /** A re-check: the earlier read's requirements, reused (quick mode). */
    target?: JobTarget;
    /** Call statements the user ticked to keep. */
    spoken?: string[];
  };

  if (!body.snapshot?.text) {
    return NextResponse.json(
      { ok: false, message: "No job description to read against." },
      { status: 400 },
    );
  }
  if (!body.docs?.length) {
    return NextResponse.json(
      { ok: false, message: "No candidate material to read." },
      { status: 400 },
    );
  }

  const args = {
    snapshot: body.snapshot.text
      ? body.snapshot
      : snapshotFromPaste(body.snapshot.text),
    docs: body.docs.map((d) => fromPlainText(d.text, d.id)),
    notes: body.notes,
  };
  // Quick is the default: it is what the product leads with. Detailed is the
  // reference read, asked for explicitly.
  const mode: ReadMode = body.mode === "detailed" ? "detailed" : "quick";
  // Bounded: these are the user's own statements, a few sentences each.
  const spoken = Array.isArray(body.spoken)
    ? body.spoken.filter((x): x is string => typeof x === "string").slice(0, 30).map((x) => x.slice(0, 600))
    : undefined;
  const target =
    body.target && Array.isArray(body.target.requirements) ? body.target : undefined;

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (e: ReadEvent) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
        } catch {
          // The client went away. The read finishes anyway — the spend is
          // already committed — but there is nobody left to tell.
          open = false;
        }
      };
      try {
        const result =
          mode === "quick"
            ? await runQuickRead({ ...args, target, spoken, emit })
            : await runRead({
                ...args,
                // The detailed read extracts evidence from notes, so spoken
                // statements join them, labelled. It does not reuse a target.
                notes: [args.notes, spoken?.length ? `Said in a coach call:\n${spoken.join("\n")}` : ""]
                  .filter(Boolean)
                  .join("\n\n"),
                emit,
              });
        emit({ type: "done", result });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        emit({ type: "error", message: friendly(message) });
      } finally {
        if (open) controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      // no-transform stops compression middleware buffering the stream until
      // it ends, which would put the spinner straight back.
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
