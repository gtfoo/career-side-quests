/**
 * Push the voice agents in agents/ to ElevenLabs.
 *
 *   npm run push-agents -- --confirm
 *
 * The configs in agents/*.json are the source of truth and are committed, so
 * every prompt and tool a reviewer might ask about is readable in the repo.
 * This creates each agent (and tool) the first time and updates it after that,
 * writing the ids to agents/ids.json.
 *
 * It writes to the ElevenLabs account but costs nothing — agents are billed per
 * call, not per config — so it needs --confirm rather than --allow-spend.
 * Placeholders resolved here: "@agent:<name>" and "@tool:<name>", because
 * an agent config can name another agent or a tool by an id that only exists
 * once that agent or tool has been pushed.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { agentLlmSafe } from "../src/lib/voice/gate";
import { labOf, ownerVariant, type Analysis } from "../src/lib/voice/ownerAgent";

const API = "https://api.elevenlabs.io/v1/convai";
const DIR = join(process.cwd(), "agents");
const IDS = join(DIR, "ids.json");

/** Order matters: an agent must exist before another can transfer to it. */
const AGENTS = [
  { key: "hiring_manager", file: "hiring-manager.json" },
  { key: "coach", file: "coach.json" },
] as const;

/**
 * Each agent also gets an owner copy, `<key>_owner`, with ElevenLabs' post-call
 * evaluation from agents/evaluation/<file> (see src/lib/voice/ownerAgent.ts).
 */
function variants(key: string, file: string, raw: Record<string, unknown>) {
  const analysis = JSON.parse(readFileSync(join(DIR, "evaluation", file), "utf8")) as Analysis;
  const llm = (raw as { conversation_config: { agent: { prompt: { llm: string } } } }).conversation_config.agent.prompt.llm;
  // The judge reads the whole transcript, CV quotes included: same CV rule as
  // the agent's own model. And it must not share the agent's blind spots.
  if (!agentLlmSafe(analysis.analysis_llm)) {
    throw new Error(`evaluation/${file}: analysis_llm "${analysis.analysis_llm}" is not cleared for personal data`);
  }
  if (labOf(analysis.analysis_llm) === labOf(llm)) {
    throw new Error(`evaluation/${file}: the judge (${analysis.analysis_llm}) is from the same lab as the agent (${llm})`);
  }
  return [
    { key, config: raw },
    { key: `${key}_owner`, config: ownerVariant(raw as Parameters<typeof ownerVariant>[0], analysis) as Record<string, unknown> },
  ];
}

type Ids = Record<string, string>;
type Store = { agents: Record<string, string>; tools: Record<string, string>; secrets: Record<string, string> };

function load(): Store {
  try {
    const raw = JSON.parse(readFileSync(IDS, "utf8")) as Record<string, unknown>;
    const { tools, secrets, ...agents } = raw;
    return {
      agents: agents as Ids,
      tools: (tools as Record<string, string>) ?? {},
      secrets: (secrets as Record<string, string>) ?? {},
    };
  } catch {
    return { agents: {}, tools: {}, secrets: {} };
  }
}

function save(s: Store) {
  const secrets = Object.keys(s.secrets).length ? { secrets: s.secrets } : {};
  writeFileSync(IDS, JSON.stringify({ ...s.agents, tools: s.tools, ...secrets }, null, 2) + "\n");
}

/**
 * Workspace secrets a tool sends as a header ("@secret:<name>"). Only the id
 * is recorded; the value comes from the environment once, when the secret is
 * first created, and never touches the repo:
 *   voice_tool <- VOICE_TOOL_SECRET, the same value as on the server.
 * To rotate one, delete its id from agents/ids.json and push again.
 */
const SECRET_ENV: Record<string, string> = { voice_tool: "VOICE_TOOL_SECRET" };

async function ensureSecrets(s: Store, names: string[]) {
  for (const name of names) {
    if (s.secrets[name]) continue;
    const env = SECRET_ENV[name];
    const value = env ? process.env[env] : undefined;
    if (!value) throw new Error(`secret "${name}" is not in ElevenLabs yet — set ${env ?? "its env var"} for this push`);
    const out = await call("POST", "/secrets", { type: "new", name, value });
    s.secrets[name] = out.secret_id as string;
    save(s);
    console.log(`secret ${name}  created  ${s.secrets[name]}`);
  }
}

async function call(method: string, path: string, body: unknown) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text) as Record<string, unknown>;
}

/** Replace "@agent:x" / "@tool:x" / "@secret:x" strings anywhere in the config. */
function resolve(node: unknown, s: Store): unknown {
  if (typeof node === "string") {
    const m = /^@(agent|tool|secret):(.+)$/.exec(node);
    if (!m) return node;
    if (m[1] === "secret") {
      const id = s.secrets[m[2]!];
      if (!id) throw new Error(`unresolved ${node} — no such secret`);
      return { secret_id: id };
    }
    const id = m[1] === "agent" ? s.agents[m[2]!] : s.tools[m[2]!];
    if (!id) throw new Error(`unresolved ${node} — push it first`);
    return id;
  }
  if (Array.isArray(node)) return node.map((n) => resolve(n, s));
  if (node && typeof node === "object") {
    return Object.fromEntries(
      Object.entries(node).map(([k, v]) => [k, resolve(v, s)]),
    );
  }
  return node;
}

async function main() {
  if (!process.argv.includes("--confirm")) {
    console.error("This writes agents to the ElevenLabs account. Re-run with --confirm.");
    process.exit(1);
  }
  const s = load();

  for (const f of readdirSync(join(DIR, "tools")).filter((f) => f.endsWith(".json"))) {
    const text = readFileSync(join(DIR, "tools", f), "utf8");
    await ensureSecrets(s, [...text.matchAll(/"@secret:([\w-]+)"/g)].map((m) => m[1]!));
    const config = resolve(JSON.parse(text), s) as Record<string, unknown>;
    const name = config.name as string;
    if (s.tools[name]) {
      await call("PATCH", `/tools/${s.tools[name]}`, { tool_config: config });
      console.log(`tool  ${name}  updated  ${s.tools[name]}`);
    } else {
      const out = await call("POST", "/tools", { tool_config: config });
      s.tools[name] = out.id as string;
      save(s);
      console.log(`tool  ${name}  created  ${s.tools[name]}`);
    }
  }

  for (const { key, file } of AGENTS) {
    const raw = JSON.parse(readFileSync(join(DIR, file), "utf8"));
    // The CV rule, checked before anything leaves this machine: an agent sees
    // the brief and the user's speech, so its LLM must be one that does not
    // train on input.
    const llm = raw.conversation_config?.agent?.prompt?.llm as string;
    if (!agentLlmSafe(llm)) {
      throw new Error(`${file}: llm "${llm}" is not cleared for personal data (see agentLlmSafe)`);
    }
    // The backups see the same brief and speech. ElevenLabs' own default list
    // starts with Gemini, so every agent must name its backups, and each must
    // pass the same gate (found 2026-10-17).
    const backup = raw.conversation_config?.agent?.prompt?.backup_llm_config as { preference?: string; order?: string[] } | undefined;
    if (backup?.preference !== "override" || !backup.order?.length || !backup.order.every(agentLlmSafe)) {
      throw new Error(`${file}: backup_llm_config must override ElevenLabs' default with models agentLlmSafe() clears`);
    }
    for (const v of variants(key, file, raw)) {
      const config = resolve(v.config, s) as Record<string, unknown>;
      if (s.agents[v.key]) {
        await call("PATCH", `/agents/${s.agents[v.key]}`, config);
        console.log(`agent ${v.key}  updated  ${s.agents[v.key]}`);
      } else {
        const out = await call("POST", "/agents/create", config);
        s.agents[v.key] = out.agent_id as string;
        save(s);
        console.log(`agent ${v.key}  created  ${s.agents[v.key]}`);
      }
    }
  }
  save(s);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
