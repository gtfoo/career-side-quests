/**
 * The one server-side call voice needs: a short-lived conversation token for a
 * private agent. The API key stays on the server; the browser only ever holds
 * a token good for one conversation.
 */
export async function conversationToken(
  agentId: string,
): Promise<{ token: string; conversationId: string }> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversation/token?agent_id=${encodeURIComponent(agentId)}`,
    { headers: { "xi-api-key": key }, cache: "no-store" },
  );
  if (!res.ok) {
    throw new Error(`ElevenLabs token request failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }
  const body = (await res.json()) as { token: string; conversation_id: string };
  return { token: body.token, conversationId: body.conversation_id };
}
