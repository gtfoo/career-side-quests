/**
 * The owner's copy of each voice agent: the same prompt, voice, tools and
 * model, with ElevenLabs' post-call evaluation switched on.
 *
 * Owner's call, 2026-10-16. Evaluation needs ElevenLabs to keep the
 * transcript, and zero-retention mode is set per agent, not per user. Turning
 * it off on the shared agents would break the promise made to every other
 * account, so the owner (the KEEP_DATA_FOR allowlist) gets agents of their
 * own, and everyone else keeps the zero-retention ones. The variant is derived
 * here, never hand-copied, so the two cannot drift apart.
 */

/** Days ElevenLabs keeps an owner call's transcript. Owner's choice: 7, then 30 (2026-10-17) so a submitted conversation id outlives the review. */
export const OWNER_RETENTION_DAYS = 30;

export type Analysis = {
  analysis_llm: string;
  evaluation: { criteria: Array<{ id: string; name: string; conversation_goal_prompt: string }> };
  data_collection: Record<string, { type: string; description: string }>;
};

type Config = {
  name: string;
  conversation_config: { agent: { prompt: { llm: string } } };
  platform_settings: Record<string, unknown> & { privacy: Record<string, unknown> };
};

export function ownerVariant<T extends Config>(base: T, analysis: Analysis): T {
  const copy = structuredClone(base);
  return {
    ...copy,
    name: `${base.name} (owner)`,
    platform_settings: {
      ...copy.platform_settings,
      privacy: {
        ...copy.platform_settings.privacy,
        zero_retention_mode: false,
        retention_days: OWNER_RETENTION_DAYS,
        // Retention is for the transcript the evaluation reads. Audio is
        // never needed, so it is still never recorded.
        record_voice: false,
      },
      analysis_llm: analysis.analysis_llm,
      evaluation: analysis.evaluation,
      data_collection: analysis.data_collection,
    },
  };
}

/** The lab behind an ElevenLabs model id, for the different-lab judge rule. */
export function labOf(llm: string): string {
  if (llm.startsWith("claude-")) return "anthropic";
  if (llm.startsWith("gpt-")) return "openai";
  if (llm.startsWith("gemini-")) return "google";
  return llm;
}
