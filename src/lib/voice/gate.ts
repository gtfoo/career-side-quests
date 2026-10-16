import { mayTrainOnInput } from "@/lib/llm";
// A static import, not a readFileSync: the service runs from
// .next/standalone, which holds only what Next traced from imports. A path
// joined at runtime was never copied there, so the ids silently read as
// missing in production (found by the droplet agent, 2026-10-14). Imported,
// they are bundled into the build.
import pushed from "../../../agents/ids.json";

/**
 * Whether the voice features may run, and if not, why not.
 *
 * A call sends the CV-derived brief and everything the user says to two
 * parties the read never touches: ElevenLabs, and the LLM their agent runs on.
 * The CV rule in AGENTS.md applies to both, default-deny, and this is where it
 * is enforced — the token route asks here before it mints anything, so a
 * failing check means no call can start, not merely a hidden button.
 */

export type VoiceAgent = "coach" | "hiring_manager";

const AGENT_ENV: Record<VoiceAgent, string> = {
  coach: "ELEVENLABS_COACH_AGENT_ID",
  hiring_manager: "ELEVENLABS_HM_AGENT_ID",
};

/**
 * Which LLMs an agent may run on inside ElevenLabs. ElevenLabs calls these
 * providers through their APIs, whose terms do not train on API input — the
 * same reading mayTrainOnInput() makes for this app's own calls. Anything else
 * is refused, Gemini included: whether Google's free-tier terms could apply to
 * ElevenLabs' traffic is not something we can see, so it is not assumed.
 */
export function agentLlmSafe(llm: string): boolean {
  return /^(claude-|gpt-)/.test(llm) && !llm.startsWith("gpt-oss");
}

/**
 * Agent ids written by `npm run push-agents`, overridable by env.
 *
 * `owner` picks the owner's copy, which ElevenLabs evaluates and keeps for
 * OWNER_RETENTION_DAYS (src/lib/voice/ownerAgent.ts). Only an account on the
 * KEEP_DATA_FOR allowlist may ask for it. If no owner copy has been pushed,
 * the zero-retention agent is used — the direction that keeps less.
 */
export function agentId(agent: VoiceAgent, owner = false): string | null {
  const ids = pushed as unknown as Partial<Record<string, string>>;
  if (owner && ids[`${agent}_owner`]) return ids[`${agent}_owner`]!;
  return process.env[AGENT_ENV[agent]] || ids[agent] || null;
}

export function voiceStatus(): { on: boolean; why: string[] } {
  const why: string[] = [];
  if (process.env.VOICE_ENABLED !== "1") why.push("VOICE_ENABLED is not set to 1");
  if (!process.env.ELEVENLABS_API_KEY) why.push("ELEVENLABS_API_KEY is not set");
  if (mayTrainOnInput("elevenlabs")) {
    why.push(
      "ElevenLabs trains on content by default. Opt out under Terms and Privacy → Data use in the account, then set ELEVENLABS_TRAINING_OPTED_OUT=true",
    );
  }
  for (const a of Object.keys(AGENT_ENV) as VoiceAgent[]) {
    if (!agentId(a)) why.push(`no agent id for ${a} — run npm run push-agents`);
  }
  return { on: why.length === 0, why };
}
