import agentIds from "../../../agents/ids.json";
import testIds from "../../../agents/tests/ids.json";

/**
 * Eval 3a: run the ElevenLabs agent tests (agents/tests/, pushed with
 * `npm run agent-tests -- --push`) and wait for verdicts. Billed in
 * ElevenLabs credits, so only ever started by a click or a typed command.
 *
 * Which agent a test belongs to is its file prefix: hm-* is the hiring
 * manager, coach-* the coach.
 */
const API = "https://api.elevenlabs.io/v1/convai";

export type AgentTestResult = {
  repeat: number;
  tests: Array<{ test: string; agent: string; passed: number; total: number; why: string[]; credits: number }>;
  report: string;
};

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is not set on this server.");
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text.slice(0, 600)}`);
  return JSON.parse(text);
}

export async function runAgentTests(opts: { repeat?: number; only?: string } = {}): Promise<AgentTestResult> {
  const repeat = Math.max(1, Math.min(20, opts.repeat ?? 1));
  const ids = testIds as Record<string, string>;
  const groups = new Map<string, Array<{ key: string; id: string }>>();
  for (const [key, id] of Object.entries(ids)) {
    if (opts.only && !key.startsWith(opts.only)) continue;
    const agent = key.startsWith("hm-") ? "hiring_manager" : "coach";
    groups.set(agent, [...(groups.get(agent) ?? []), { key, id }]);
  }
  if (!groups.size) throw new Error("No agent tests have been pushed. Run `npm run agent-tests -- --push` first.");

  const tests: AgentTestResult["tests"] = [];
  for (const [agent, list] of groups) {
    const agentId = (agentIds as Record<string, unknown>)[agent] as string;
    const inv = await call("POST", `/agents/${agentId}/run-tests`, {
      tests: list.map((t) => ({ test_id: t.id })),
      ...(repeat > 1 ? { repeat_count: repeat } : {}),
    });
    let res = inv;
    for (let i = 0; i < 180 && res.test_runs.some((r: any) => r.status === "pending"); i++) {
      await new Promise((r) => setTimeout(r, 5000));
      res = await call("GET", `/test-invocations/${inv.id}`);
    }
    const names = new Map(list.map((t) => [t.id, t.key]));
    const per = new Map<string, AgentTestResult["tests"][number]>();
    for (const r of res.test_runs as any[]) {
      const k = names.get(r.test_id) ?? r.test_id;
      const s = per.get(k) ?? { test: k, agent, passed: 0, total: 0, why: [] as string[], credits: 0 };
      s.total++;
      if (r.status === "passed") s.passed++;
      else if (r.condition_result?.rationale) {
        const why = r.condition_result.rationale?.summary ?? JSON.stringify(r.condition_result.rationale);
        s.why.push(String(why).slice(0, 300));
      }
      s.credits += Number(r.credits_used ?? 0);
      per.set(k, s);
    }
    tests.push(...per.values());
  }

  const report = [
    `# Eval 3a — agent tests on ElevenLabs (${repeat}× each)`,
    ``,
    ...tests.map(
      (t) =>
        `- ${t.passed === t.total ? "✓" : "✗"} **${t.test}** (${t.agent}): ${t.passed}/${t.total}${t.credits ? ` · ${t.credits} credits` : ""}` +
        t.why.slice(0, 2).map((w) => `\n  - ${w}`).join(""),
    ),
  ].join("\n");
  return { repeat, tests, report };
}
