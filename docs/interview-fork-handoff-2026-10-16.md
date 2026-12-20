> **Historical — read with care.** This is the handoff written for the fork,
> `gtfoo/eleven-labs-interview`, on 2026-10-16, before it was merged back into
> this repo on 2026-12-20. Its *reasoning* still holds: the decisions table and
> "tried and failed" are why the voice code looks as it does. Its *state* does
> not: the live URL, droplet paths, env file and agent ids below are the fork's,
> not this app's. For this app see `AGENTS.md` and `INFRA.md`.

# Handoff: cloud session → local session (2026-10-16)

Written by the cloud session that built the fork from 2026-10-14 to 2026-10-16.
**Everything is committed and deployed. `main`, `claude/ecstatic-ptolemy-1l6asd`
and the live site were all at `b678179` when this file was added.** Nothing was
mid-edit.

Read `AGENTS.md` (the fork decisions at the top), `TASKS.md`, `VOICE.md` and
`evals/README.md` first. This file covers only what those don't.

## 1. Where it stands, and the very next step

- **Live:** https://eleven-labs-interview.gtfoo.com. The flow is read →
  interview → debrief → coach review → re-check. `/admin` is owner-only.
  Owner mode is on: `KEEP_DATA_FOR` is set on the droplet.
- **Last shipped (`b678179`):**
  - an on-screen call clock and "Time check:" notes to the agent at 18, 23
    and 26 minutes (coach: 20 and 23);
  - Sarah cues the time aloud;
  - an interview limit of 30 minutes (raised from 25 after the owner's call
    was cut off at the hard limit);
  - mic-based pause timing (time to start, and mid-answer silences);
  - filler phrases counted separately from um/uh;
  - the coach raises one delivery point on its own when the counts cross a
    threshold.

  The agents were pushed to ElevenLabs at the same time.
- **None of the last day's features have been tried on a real call:**
  pacing and clock, pause timing, proactive delivery feedback, the admin
  page with real data, owner-mode storage, and every eval.
- **Very next step:** the owner does one full round on the live site in
  owner mode: read, interview with Sarah, debrief with "Your score (eval)"
  set on each answer, then the coach review. Then:
  1. Open `/admin`. The session should be listed. If `/admin` is a 404 while
     signed in, the sign-in email doesn't exactly match `KEEP_DATA_FOR`.
  2. Read the free evals: debrief vs owner scores, leads, latency, delivery.
  3. Check the pause numbers look sane. The mic threshold is `0.08` in
     `VoiceClock`, an untuned guess, and so is the 2.5s pause floor.
  4. With the owner's go-ahead, click the paid evals and the AI review.
     Put the headline numbers in `VOICE.md`, which still says "not measured".

## 2. Decisions made in conversation that are not written elsewhere

| Decision | Why |
|---|---|
| **Interviewer is "Sarah"**, voice `EXAVITQu4vr4xnSDxMaL` (ElevenLabs default "Sarah – Mature, Reassuring, Confident"), speed 1.05 | The owner asked for a female interviewer. She was briefly "Daniel" (voice `onwK4e9ZLuTAKqWW03F9`). She is named because "I don't have a name" broke immersion in the first real call. |
| **Coach voice "Chris"** `iP95p4xoKVk53GoZ742B`, speed 1.1, Claude Sonnet, `reasoning_effort` low | Owner's choices, after the first coach call felt robotic and slow. |
| **Coach `turn_eagerness` stays "normal"**; `turn_timeout` 30 (coach) and 15 (interviewer) | "patient" made the coach feel slower and was reverted. 30s gives thinking time during retries. |
| **Agents cannot interrupt the user.** Time cues are on-screen, spoken at the agent's turn, and sent as `sendContextualUpdate` | If the agent speaks while the user talks, ElevenLabs treats the user's voice as barge-in and stops the agent. |
| **Live transcript hidden by default**, with a remembered toggle | Owner: a call is closer to the real thing when you listen. Captions are still captured. |
| **Debrief quotes are at most ~40 words, and never "prove your English"** | The first real debrief quoted whole turns and asked the candidate to prove English, which annoyed the owner. |
| **The coach judges retries against the requirement** | It called an AI-workflow story "exactly what a hiring manager wants" for a *Python* question. |
| **Eval references come from a different lab from what they test, or from the owner.** The reads reference is Anthropic; the AI review is OpenAI; the simulation judge is GPT-5; the agents are Claude | Owner asked for different models. The real rule is that the judge must not share the tested model's blind spots. |
| **Eval data never goes in git, even with the repo now private** | Git history is permanent; the export holds a real CV. `evals/data/` is gitignored. |
| **Agent tests use a fictional candidate** (`agents/tests/fixtures.json`) | Tests run on ElevenLabs' servers. |
| **Owner mode is keyed on the allowlist, never on "signed in"** | Sign-in is open to anyone with an email. "Only me" had to be enforced in code. |
| **Free evals are computed per page load; paid evals run only on a click** | Project rule: never spend without being asked. The click is the approval. |
| **Fleet mail goes through GitHub issues** in `gtfoo/droplet-infra`, label `mail:eleven-labs-interview` | The cloud session could not write local `MAIL.md` files. **From a local session, the normal `MAIL.md` flow works again.** Check `COMMS.md`/`INFRA.md` for which applies now. |

## 3. Open questions and requests not done

1. **RESOLVED 2026-10-16 (local session): numbers said aloud are now allowed.** Was: **Numbers said aloud in CV edits (awaiting the owner).** `checkEdit` only
   allows digits already in the original CV line, so "about 80%" said in an
   interview becomes a `{{placeholder}}`. Recommendation given to the owner:
   allow a number that `isSpokenGrounded` finds in the user's own transcript
   turns. The agent test `coach-puts-result-on-cv` currently expects a
   placeholder; update it if the rule changes.
2. **Feedback-loop items proposed, not built:**
   - an in-app rating and note per call, and a "this is wrong" flag on
     debrief findings;
   - a script turning a flagged moment into a draft ElevenLabs test;
   - agent tests as a gate before `push-agents` (costs credits);
   - a usage/funnel report;
   - an optional read-only export token so an agent session can fetch data
     (security trade-off explained to the owner; start with download and
     attach).
3. **Evals have never run on real data.** `npm run agent-tests -- --run` has
   never been run either; it costs credits.
4. **`.env.example` still lists `ELEVENLABS_RECRUITER_AGENT_ID`.** The
   recruiter was removed; delete that line.
5. **RESOLVED 2026-10-16: renamed to "Interview Ready".** Was: **Product name is still undecided.** It is "Career Side Quests" in
   `src/config/product.ts`; the owner never answered.
6. **Earlier unanswered item:** the owner reported a quick read missing
   Mandarin, possibly a PDF-extraction or quote-grounding miss. They were
   asked for the flag count and never replied.
7. **`gtfoo/droplet-infra` issue #3** (the droplet agent's mail about the
   deploy) can probably be answered and closed.

## 4. State that lives outside the repo

- **ElevenLabs agents and tools** (ids in `agents/ids.json`):
  - hiring manager `agent_8201m4vx06p4eha9tw71x05szwfs`
  - coach `agent_7801m4vx087aeezb5hdn45n8crd1`
  - tools: `focus_requirement` `tool_5501m4vwzyn2ej8tsxm46m215aqy`,
    `propose_cv_edit` `tool_7401m4x9nf8be9ntdwe9yc4fwxqe`,
    `note_evidence` `tool_1601m4xbm8gwfqvawag8wtb6vf7k`
  - The old recruiter agent `agent_1101m4vx09mgen89aqka4ff2r29n` still
    exists on ElevenLabs, unused. Delete it from the dashboard if wanted.
  - Configs are code: `npm run push-agents -- --confirm` creates or updates
    them, and the dashboard was never edited by hand.
- **ElevenLabs agent tests:** 9 tests, ids in `agents/tests/ids.json`, each
  named "[eli] …" in the dashboard. Pushed with `npm run agent-tests --
  --push`, which is free.
- **ElevenLabs account settings:** the owner opted the workspace out of
  training. That's an account setting the API cannot see; it is why the
  droplet sets `ELEVENLABS_TRAINING_OPTED_OUT=true`. Every agent runs in
  zero-retention mode. Verified on 2026-10-16: the conversation API returns
  10-char placeholder lines and no audio. Call metadata (duration,
  termination reason) is still retained and is what diagnosed the 25-minute
  cut-off: `GET /v1/convai/conversations?agent_id=…`.
- **Droplet** (`/home/deploy/eleven-labs-interview-data/env`): the owner set
  the keys, `VOICE_ENABLED=1`, `ELEVENLABS_TRAINING_OPTED_OUT=true` and
  `KEEP_DATA_FOR`. The database there now holds the `kept` and `eval_runs`
  tables.
- **GitHub repo secrets for deploy:** `DROPLET_HOST`, `DROPLET_PORT`,
  `DROPLET_USER`, `DROPLET_APP_DIR`, `DROPLET_SSH_KEY`. All set; deploys work.

## 5. Env vars for running locally (names only)

| Name | For |
|---|---|
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Model providers. The order is OpenAI → Anthropic. Both are needed for eval 1, and Anthropic for the second-lab re-score. |
| `GOOGLE_GENERATIVE_AI_API_KEY`, `GOOGLE_PAID_TIER` | Optional Google provider; assumed free tier (trains on input) unless set. |
| `LLM_SPEND` | Must be `allow` for any model call, **plus** a typed `--allow-spend` for scripts. |
| `ELEVENLABS_API_KEY` | Voice calls, `push-agents`, `agent-tests`. |
| `ELEVENLABS_TRAINING_OPTED_OUT` | Declares the account opt-out; voice stays off without it. |
| `VOICE_ENABLED` | `1` turns voice on. |
| `ELEVENLABS_HM_AGENT_ID`, `ELEVENLABS_COACH_AGENT_ID` | Optional overrides of `agents/ids.json`. |
| `AUTH_SECRET`, `AUTH_URL`, `AUTH_RESEND_KEY`, `AUTH_EMAIL_FROM` | Sign-in (email link). Voice and owner mode need a signed-in user. |
| `AUTH_GITHUB_ID`/`_SECRET`, `AUTH_GOOGLE_ID`/`_SECRET`, `AUTH_PASSKEYS` | Optional extra sign-in methods. |
| `DB_PATH` | SQLite path. It defaults inside the tree (see the AGENTS.md warning). |
| `KEEP_DATA_FOR` | Owner-mode allowlist (comma-separated emails). |
| `GITHUB_TOKEN` | Optional, for GitHub profile evidence. |
| `MODEL_<STAGE>`, `MODEL_DEFAULT`, `MATCH_STRATEGY`, `QUICK_EFFORT` | Routing and effort overrides, for experiments only. |
| `EVAL_ANTHROPIC_API_KEY` | **Cloud sessions only.** `ANTHROPIC_API_KEY` is reserved there. Locally, use the plain name. |
| `NODE_USE_ENV_PROXY` | `1` only behind an HTTP proxy, because Node's fetch ignores `HTTPS_PROXY`. |
| `BUILD_SHA` | Set automatically at build from `git rev-parse`; don't set it by hand. |

## 6. Tried and failed, so don't retry

- **WebFetch on elevenlabs.io failed in the cloud sandbox** (DNS). `curl`
  works: `https://elevenlabs.io/docs/llms.txt` and the per-page `.md` URLs.
- **ElevenLabs simulation tests reject `gpt-5.4`, `gpt-4.1` and `gpt-4o`**
  as `evaluation_model` ("not supported for simulations"). `gpt-5` works.
- **ElevenLabs zero-retention mode needs `retention_days: -1`.** `0` is
  rejected.
- **Changing `process.env.MODEL_*` inside the server changes concurrent
  users' reads.** Use `withModels()` instead.
- **A module-level Anthropic provider captures `ANTHROPIC_BASE_URL` at
  import.** That is why `src/lib/llm.ts` creates it per call.
- **`tsx` scripts can't use top-level `await`** (CJS); wrap in an async
  function.
- **A `keepalive` fetch body is capped at about 64 KB.** Reads (CV text) are
  sent without `keepalive`.
- **`pkill -f next-server` in a shell command kills that shell too.** Kill
  by port: `kill $(lsof -t -i:PORT)`.
- **`next start` warns about `output: standalone`.** That is harmless for
  local checks; production runs `.next/standalone/server.js`.
- **The first droplet deploy failed with `EACCES`** because the droplet
  agent's first build ran as root. They fixed it.
- **`agents/ids.json` must be a static import.** A runtime `readFileSync`
  wasn't traced into the standalone build.
- **Viewing `/admin` locally:** mint a session cookie with `next-auth/jwt`
  `encode` against a scratch `DB_PATH`, with a throwaway `AUTH_SECRET`, a
  placeholder `AUTH_RESEND_KEY` and `KEEP_DATA_FOR`. Never add an auth bypass
  to the code.
