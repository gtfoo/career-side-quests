# Evals

Measurements of the parts where a model makes a judgement the user acts on.
Everything decided in code (quote checks, scoring arithmetic, CV-edit rules,
privacy gates) is covered by `npm test` instead.

The data is the owner-mode export: the account page's "Download everything
(JSON)" button, or `GET /api/keep?export=1`. Save it as
`evals/data/kept.json`. **`evals/data/` is gitignored and must stay that way.**
It holds a real CV and real transcripts, and git history is permanent, so a
private repo is not a reason to commit it. The reports are written there too,
because they quote the CV.

| | What it answers | Reference | Model calls |
|---|---|---|---|
| **1. Reads**: `npm run eval:reads -- --allow-spend` | Is the quick read (the default) honest, or just fast? Does it lean generous? | The detailed pipeline on a **different lab** (default `anthropic:claude-opus-4-8`) over the **same requirements** | Yes: one quick and one detailed read per read |
| **2. Debrief**: `npm run eval:debrief` | Does the debrief score answers the way the owner would, and pick the same things to practise? | **The owner's own scores** ("Your score (eval)" on the debrief page, owner mode) | None for stored debriefs. `--rescore --allow-spend` adds both labs' fast models |
| **3a. Agent behaviour**: `npm run agent-tests -- --push`, then `-- --run [--repeat 5]` | Does Sarah keep the interview rules? Does the coach judge retries honestly and stay inside the number rules? | ElevenLabs Agent Testing, on a **fictional** candidate (`agents/tests/fixtures.json`). Simulations are judged by GPT-5, a different lab from the Claude agents | Billed in ElevenLabs credits per run (`--push` is free) |
| **3b. Real calls**: `npm run eval:calls` | Did the agents break a rule on a real call? What is the reply latency? | Literal patterns (`src/lib/evals/callRules.ts`); a hit is a lead to check | None |

## The admin page

`/admin` on the live site, open only to the owner allowlist, runs all of
this against the database directly. No export is needed.

- **Free evals run on every load.** That covers the debrief against your
  scores, the rule-check leads, reply latency and delivery, per session and
  across sessions. They are plain code over stored records, so they are always
  current and nothing is stored.
- **Results are grouped by build.** Each stored record is stamped with the
  commit that produced it and a fingerprint of each agent config. A prompt
  change therefore shows up as a step in the "By version" table.
- **Paid evals run when you click.** Eval 1, eval 2 re-scoring, the agent
  tests and the per-session **AI review** each run in the background on the
  server. Their reports are kept in the `eval_runs` table and shown on the
  page. A run cut off by a deploy is reported as interrupted.
- **The AI review** reads one session: transcripts with timings, the debrief,
  your scores and the rule leads. It recommends concrete changes to the
  interviewer, the coach, the debrief scoring, the read or the product. Each
  recommendation is backed by quoted lines, and code checks every quote
  against the transcript; a recommendation with no real quote is dropped. It
  runs on OpenAI, a different lab from the Claude agents.

The scripts below run the same code (`src/lib/evals/`) from a command line,
on an export.

## Reading the numbers

- **Bias** is the mean of candidate minus reference, in levels (0–3). Above 0
  means the thing being tested scores people higher than the reference: for
  the quick read, the default would be flattering people. This number matters
  most.
- **Within one** is the share of requirements within one level. A model
  scoring the same CV twice rarely beats about 90% here, so do not chase 100%.
- For eval 2, **"practise-first it also picked"** compares the debrief's top
  three with the top three your own scores imply. Both are computed by the
  same code (`humanDebrief`), so only the judge differs.
- Eval 3a runs each test `--repeat` times and reports a pass rate. One pass
  shows the agent *can* behave; a rate shows how often it *will*.

## Why different labs

The reference must not share the tested model's blind spots: models rate
their own work favourably, and two models from one lab fail in similar ways.
So eval 1's reference runs on the other lab, eval 3's judge is GPT while the
agents run on Claude, and eval 2 uses a human, which beats any model. With one
provider's key, eval 1 refuses to run rather than quietly comparing a lab with
itself.

## Running them

- **Keys:** eval 1 needs both `OPENAI_API_KEY` and an Anthropic key. In a
  Claude Code cloud session, set the Anthropic key as `EVAL_ANTHROPIC_API_KEY`:
  `ANTHROPIC_API_KEY` is reserved there and never reaches the shell, and the
  session's `ANTHROPIC_BASE_URL` would misroute the calls. The eval scripts
  use the key under that name and drop the base URL, for their own process
  only. Elsewhere, a plain `ANTHROPIC_API_KEY` works. The
  agent tests need `ELEVENLABS_API_KEY`, and behind a proxy
  `NODE_USE_ENV_PROXY=1`.
- **Spend:** any model spend needs `LLM_SPEND=allow` plus a typed
  `--allow-spend`, like every other script.
