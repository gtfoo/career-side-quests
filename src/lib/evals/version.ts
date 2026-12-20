import { createHash } from "node:crypto";
import hiringManager from "../../../agents/hiring-manager.json";
import coach from "../../../agents/coach.json";
import type { Stamp } from "./types";

/**
 * Which version produced a record: the commit the server was built from, and
 * a short fingerprint of each agent config bundled with it. The agents are
 * pushed to ElevenLabs separately (npm run push-agents), so the fingerprint is
 * what the code believes is live — right as long as agents are pushed when
 * their configs change, which is the rule.
 */
const fingerprint = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 8);
const AGENTS = { hiring_manager: fingerprint(hiringManager), coach: fingerprint(coach) };

export function stamp(): Stamp {
  return { build: process.env.BUILD_SHA ?? "dev", agents: AGENTS, at: new Date().toISOString() };
}
