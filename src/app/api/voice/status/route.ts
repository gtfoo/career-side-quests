import { voiceStatus } from "@/lib/voice/gate";

/**
 * Whether to offer voice at all. Says only yes or no: the reasons name
 * configuration, which is for the server log, not for every visitor.
 */
export async function GET() {
  const s = voiceStatus();
  if (!s.on) console.info(`[voice] off: ${s.why.join("; ")}`);
  return Response.json({ on: s.on });
}
