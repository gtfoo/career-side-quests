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

export type CallAnalysis = {
  /** "done" once ElevenLabs has finished analysing; until then, no results. */
  status: string;
  summary: string | null;
  criteria: Array<{ id: string; result: "success" | "failure" | "unknown"; rationale: string }>;
  data: Array<{ id: string; value: unknown; rationale: string }>;
  /** Why the call ended, in ElevenLabs' words, and any error or warnings. */
  ended: { reason: string | null; error: string | null; warnings: string[]; durationSecs: number | null };
  /**
   * ElevenLabs' own timing of each agent reply, in seconds, by metric name
   * (e.g. how long the LLM took to its first token). The browser cannot see
   * this split; it is the reliable source for "why was that reply slow".
   */
  turns: Array<{ at: number; llm: string | null; interrupted: boolean; metrics: Record<string, number> }>;
};

/**
 * ElevenLabs' own post-call evaluation of one conversation: the criteria in
 * agents/evaluation/, judged by a model from a different lab. Only the owner's
 * agents are evaluated and keep their conversations; for anything else this
 * returns null. A free read, never cached — results arrive a little after the
 * call ends.
 */
export async function callAnalysis(conversationId: string): Promise<CallAnalysis | null> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key || !/^[\w-]+$/.test(conversationId)) return null;
  const res = await fetch(
    `https://api.elevenlabs.io/v1/convai/conversations/${conversationId}`,
    { headers: { "xi-api-key": key }, cache: "no-store" },
  ).catch(() => null);
  if (!res?.ok) return null;
  const body = (await res.json()) as {
    status?: string;
    metadata?: {
      call_duration_secs?: number;
      termination_reason?: string;
      error?: { code?: number; reason?: string; message?: string } | null;
      warnings?: string[];
    };
    transcript?: Array<{
      role?: string;
      time_in_call_secs?: number;
      producing_llm?: string;
      interrupted?: boolean;
      conversation_turn_metrics?: { metrics?: Record<string, { elapsed_time?: number }> } | null;
    }>;
    analysis?: {
      transcript_summary?: string;
      evaluation_criteria_results?: Record<string, { criteria_id: string; result: CallAnalysis["criteria"][number]["result"]; rationale: string }>;
      data_collection_results?: Record<string, { data_collection_id: string; value?: unknown; rationale: string }>;
    } | null;
  };
  const a = body.analysis ?? null;
  return {
    status: body.status ?? "unknown",
    summary: a?.transcript_summary ?? null,
    criteria: Object.values(a?.evaluation_criteria_results ?? {}).map((c) => ({ id: c.criteria_id, result: c.result, rationale: c.rationale })),
    data: Object.values(a?.data_collection_results ?? {}).map((d) => ({ id: d.data_collection_id, value: d.value ?? null, rationale: d.rationale })),
    ended: {
      reason: body.metadata?.termination_reason || null,
      error: body.metadata?.error ? [body.metadata.error.code, body.metadata.error.reason, body.metadata.error.message].filter(Boolean).join(" · ") || null : null,
      warnings: body.metadata?.warnings ?? [],
      durationSecs: body.metadata?.call_duration_secs ?? null,
    },
    turns: (body.transcript ?? [])
      .filter((t) => t.role === "agent")
      .map((t) => ({
        at: t.time_in_call_secs ?? 0,
        llm: t.producing_llm ?? null,
        interrupted: Boolean(t.interrupted),
        metrics: Object.fromEntries(
          Object.entries(t.conversation_turn_metrics?.metrics ?? {})
            .filter(([, v]) => typeof v?.elapsed_time === "number")
            .map(([k, v]) => [k, v.elapsed_time!]),
        ),
      })),
  };
}
