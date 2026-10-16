/**
 * Eval 3, part one — the voice agents' behaviour, tested on ElevenLabs.
 *
 *   npm run agent-tests -- --push      create/update the tests in agents/tests/ (free)
 *   npm run agent-tests -- --run [--repeat 5] [--only hm-]
 *                                      run them; BILLED in ElevenLabs credits
 *
 * Tests are code, like the agents: agents/tests/<name>.json, with ids in
 * agents/tests/ids.json. Every test uses the fictional candidate in
 * fixtures.json — tests run on ElevenLabs' servers, and nothing real belongs
 * there. Three kinds (ElevenLabs Agent Testing): "llm" judges the agent's
 * next reply, "tool" checks a tool call and its parameters, "simulation" runs
 * a whole conversation against a simulated candidate.
 *
 * The judge is a different lab from the agents: both agents run on Claude,
 * and simulation tests name GPT-5 as the evaluation model (ElevenLabs rejected gpt-5.4, gpt-4.1 and gpt-4o for simulations on 2026-10-16). (For "llm" tests the
 * docs do not say which model judges — treat those pass rates as one signal,
 * and the transcript checks in scripts/evals/calls.ts as another.)
 *
 * --repeat N runs each test N times (2-20) and reports a pass rate: one pass
 * shows the agent CAN behave; a rate shows how often it WILL.
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runAgentTests } from "../src/lib/evals/agentTests";

const API = "https://api.elevenlabs.io/v1/convai";
const DIR = join(process.cwd(), "agents", "tests");
const IDS_FILE = join(DIR, "ids.json");
const AGENT_IDS = JSON.parse(readFileSync(join(process.cwd(), "agents", "ids.json"), "utf8")) as Record<string, unknown> & {
  tools: Record<string, string>;
};
const FIXTURES = JSON.parse(readFileSync(join(DIR, "fixtures.json"), "utf8")) as Record<string, Record<string, string>>;

type TestFile = { agent: "hiring_manager" | "coach"; fixture: string; type: string; name: string } & Record<string, unknown>;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function call(method: string, path: string, body?: unknown) {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 800)}`);
  return JSON.parse(text) as Record<string, any>;
}

/** "@tool:x" → the tool's id, anywhere in the test. */
function resolve(node: unknown): unknown {
  if (typeof node === "string") {
    const m = /^@tool:(.+)$/.exec(node);
    if (!m) return node;
    const id = AGENT_IDS.tools[m[1]!];
    if (!id) throw new Error(`unknown tool ${m[1]} — push the agents first`);
    return id;
  }
  if (Array.isArray(node)) return node.map(resolve);
  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, resolve(v)]));
  return node;
}

function tests(): Array<{ key: string; file: TestFile }> {
  const only = arg("only");
  return readdirSync(DIR)
    .filter((f) => f.endsWith(".json") && f !== "fixtures.json" && f !== "ids.json")
    .map((f) => ({ key: f.replace(/\.json$/, ""), file: JSON.parse(readFileSync(join(DIR, f), "utf8")) as TestFile }))
    .filter((t) => !only || t.key.startsWith(only));
}

function body(t: TestFile) {
  const { agent: _agent, fixture, ...rest } = t;
  const vars = FIXTURES[fixture];
  if (!vars) throw new Error(`unknown fixture ${fixture}`);
  return resolve({ ...rest, name: `[eli] ${t.name}`, dynamic_variables: vars });
}

function loadIds(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(IDS_FILE, "utf8"));
  } catch {
    return {};
  }
}

async function push() {
  const ids = loadIds();
  for (const { key, file } of tests()) {
    if (ids[key]) {
      await call("PUT", `/agent-testing/${ids[key]}`, body(file));
      console.log(`test  ${key}  updated  ${ids[key]}`);
    } else {
      const r = await call("POST", "/agent-testing/create", body(file));
      ids[key] = r.id;
      console.log(`test  ${key}  created  ${r.id}`);
    }
    writeFileSync(IDS_FILE, JSON.stringify(ids, null, 2) + "\n");
  }
}

async function run() {
  // Shared with the admin page's "Eval 3a" button.
  const r = await runAgentTests({ repeat: Number(arg("repeat") ?? "1"), only: arg("only") });
  console.log(r.report);
}

const mode = process.argv.includes("--push") ? push : process.argv.includes("--run") ? run : null;
if (!mode) {
  console.log("npm run agent-tests -- --push   (create/update tests, free)\nnpm run agent-tests -- --run [--repeat N] [--only prefix]   (billed in ElevenLabs credits)");
} else {
  mode().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
