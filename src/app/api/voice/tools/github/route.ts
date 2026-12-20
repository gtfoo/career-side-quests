import { timingSafeEqual } from "node:crypto";
import { readGithub } from "@/lib/ingest/github";
import { check } from "@/lib/ratelimit";
import { voiceStatus } from "@/lib/voice/gate";

/**
 * The coach's check_github tool (agents/tools/check_github.json): a webhook
 * ElevenLabs calls mid-conversation, which reads a public GitHub profile.
 *
 * The caller is ElevenLabs, not the browser, so there is no session to check.
 * It proves itself with a shared secret instead: VOICE_TOOL_SECRET here, the
 * same value stored as a workspace secret in ElevenLabs and sent as the
 * x-tool-secret header. Without it this is an open GitHub proxy, so a missing
 * or wrong secret is a 404, like every other flag-gated route.
 *
 * Only public data goes in or out: a username, and what GitHub shows anyone.
 * Nothing is stored. The text is the same deliberately unflattering summary
 * the read uses (readGithub), so the coach hears "mostly JavaScript" when that
 * is the truth.
 */
export const maxDuration = 30;

const MAX_CHARS = 3500;

function authorised(request: Request): boolean {
  const want = process.env.VOICE_TOOL_SECRET;
  const got = request.headers.get("x-tool-secret");
  if (!want || !got) return false;
  const a = Buffer.from(want);
  const b = Buffer.from(got);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!voiceStatus().on || !authorised(request)) {
    return Response.json({ ok: false, message: "not found" }, { status: 404 });
  }
  // One budget for every call: GitHub allows 60 requests an hour without a
  // token, and one profile read is up to 13 of them.
  const rate = check("tool:github", { limit: 30, windowMs: 60 * 60 * 1000 });
  if (!rate.ok) {
    return Response.json({ ok: false, message: "GitHub has been checked a lot this hour. Tell them you can't look right now, and move on." });
  }

  let username = "";
  try {
    username = String(((await request.json()) as { username?: unknown }).username ?? "").trim();
  } catch {
    /* handled below */
  }
  if (!username) {
    return Response.json({ ok: false, message: "No username given. Ask them for their GitHub username." });
  }

  const out = await readGithub(username);
  if (!out.ok) {
    // An expected outcome the coach can say out loud, not an error.
    return Response.json({ ok: false, message: out.message });
  }
  const text = out.doc.text.length > MAX_CHARS ? `${out.doc.text.slice(0, MAX_CHARS)}\n[…more repositories not shown]` : out.doc.text;
  return Response.json({
    ok: true,
    profile: `github.com/${out.handle}`,
    repositories: out.repoCount,
    summary: text,
    note: "Public GitHub data, read just now. Say what it shows in a sentence or two, including anything that does not support what they said. It is not on their CV: to count it, they add it there or add their GitHub to the read.",
  });
}
