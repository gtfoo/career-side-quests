import { currentUser } from "@/auth";
import { mayUseVoice, voiceStatus } from "@/lib/voice/gate";

/**
 * Whether to offer voice to THIS visitor. Says only yes or no: the reasons name
 * configuration, which is for the server log, not for every visitor.
 *
 * "on" requires the feature to be configured AND the signed-in account to be on
 * the allowlist. Configured is not enough: the read screen's only test is this
 * flag, so a public visitor would otherwise be shown a paid feature they cannot
 * use — and, signed out, be invited to make an account for it. The session and
 * debrief routes still refuse independently; this decides what is shown, not
 * what is allowed.
 */
export async function GET() {
  const s = voiceStatus();
  if (!s.on) {
    console.info(`[voice] off: ${s.why.join("; ")}`);
    return Response.json({ on: false });
  }
  const user = await currentUser();
  return Response.json({ on: mayUseVoice(user?.email) });
}
