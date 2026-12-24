# Working on Interview Ready

**Renamed from Career Side Quests on 2026-12-24** (owner: everything —
brand, host, repo, service, data folder, usage name, local folder). The old
host redirects; browser-saved reads at the old address were knowingly left
behind (owner's call). History, letters and the archive keep the old name;
"side quest" stays as product vocabulary — it names a feature, not the app.

## Voice: the mock interview and coach

Built in the fork `gtfoo/eleven-labs-interview` (2026-10-14 to 10-16) and merged
back here on 2026-12-20 with its history, so this repo now carries both. The
fork's deployment at `eleven-labs-interview.gtfoo.com` is a separate service and
is **not** this app. This app deploys as `interview-ready` on port 3002 —
see `INFRA.md`. The fork's identity arrived in `product.ts`, the `deploy.sh`
defaults and the CI concurrency group on merge, silently, because none of it
conflicted; all three were reset. A merge in either direction re-arms that
trap, so check those three after any future one — **and a fourth,
`src/lib/report.ts`'s `APP`**, the name usage and user counts are filed under
in the shared usage directory (gtfoo, 2026-12-24). The fork has carried this
app's name there since August, so both apps wrote the same files: usage summed,
user counts last-writer-wins. Ours is right; the name must be unique per
deployed service.

- **Voice is allowlisted, default-deny** (owner, 2026-12-20). `VOICE_ALLOWED_FOR`
  (comma-separated emails) decides who may start a call or have an interview
  scored, because both spend the owner's money. Unset means nobody. Before
  this, the only test was "signed in" — and sign-in is open to any email — so
  any account could start a paid call. `mayUseVoice()` in `src/lib/voice/gate.ts`
  is checked in the session and debrief routes before anything is minted or
  scored, and `/api/voice/status` only reports `on` to an allowlisted account,
  so the public is never shown a feature it cannot use.
- **`VOICE_ALLOWED_FOR` is not `KEEP_DATA_FOR`, and must not be merged with
  it.** One decides who may *spend*; the other whose personal data the server
  *keeps*. A tester given voice access goes in the first only, so their CV and
  transcripts stay in their own browser. Owner mode implies voice access, one
  way: whoever is kept is the owner.
- **`agents/ids.json` is empty here on purpose.** The fork's ids named agents
  whose `check_github` tool is baked, server-side at ElevenLabs, to call back
  to the fork's URL; reused here, every GitHub check from this app's interviews
  would have hit the other site. Voice stays off ("no agent id") until
  `npm run push-agents -- --confirm` creates this app's own agents from
  `agents/`, whose tool URL now names this host.
- **The app is public, so design for strangers** (owner, 2026-12-20). The
  read, the CV and every transcript stay in the visitor's browser. `kept.ts`
  warned that opening to the public needs consent, retention limits and an
  export path before storing other people's data — that holds as long as
  `KEEP_DATA_FOR` names the owner and nobody else. Keep it that way.
- **Owner mode is the one exception to the rule below** (owner, 2026-10-16).
  Accounts listed in `KEEP_DATA_FOR` (env, comma-separated emails) have their
  reads (CV and posting text included), interviews, debriefs and call
  transcripts kept server-side in the `kept` table (`src/lib/store/kept.ts`),
  for evals and history. Sign-in is open to anyone, so never key this on
  "signed in" — only on the allowlist. The page copy changes for those
  accounts, because "nothing is kept" would be false for them. **Before
  opening the app to the public, this must be reviewed** — the open task in
  `TASKS.md` lists what.
- **Nothing personal is stored on the server.** The read already lives in the
  browser (`src/lib/store/local.ts`); voice features follow that. The one
  exception the owner approved: statements the user *explicitly ticks* after a
  call, kept as short quotes and deleted with the read. The CV and job text are
  never stored. The last interview's transcript and debrief live in the
  browser too (the coach's review needs the transcript); the next interview
  replaces them, and the debrief page deletes them on request.
  **Owner mode is the exception to all of this** (2026-10-16): for accounts on
  `KEEP_DATA_FOR`, reads, CVs and transcripts are kept on the server, and calls
  run on owner copies of the agents that ElevenLabs keeps for 30 days to
  evaluate them (`src/lib/voice/ownerAgent.ts`). Everyone else's calls stay
  zero-retention. Never route a non-allowlisted account to an owner agent.
- **The flow is read → interview → coach review** (owner, 2026-10-15). The
  review covers the answers *and* the CV; its `note_evidence` may quote the
  interview as well as the review call. The walkthrough is the secondary path,
  and leads only on a long shot.
- **One interviewer: a hiring manager who also covers the recruiter screen**
  (owner, 2026-10-15). The recruiter agent was removed from `agents/`; its
  ElevenLabs agent still exists, unused. The plan is fixed before the call by
  `interviewPlan()`, so the debrief scores exactly what was asked.
- **The debrief is scored in code after one model call** (`debrief.ts`): a
  quote must be the candidate's own turn, never the interviewer's; a short
  agreeing reply caps at 1; undersold/unsupported is arithmetic against the CV
  levels. `debrief.ts` must stay pure — the pages import it; the model call is
  in `debriefScore.ts`. Each example is also broken into STAR-R (Situation,
  Task, Action, Result, Reflection; owner, 2026-10-17), every part a checked
  quote of the candidate's own words. STAR-R is for coaching and never moves
  the level.
- **Spoken quotes are matched with `isSpokenGrounded`, not `isGrounded`.** The
  recogniser glues words at segment boundaries ("aclient-facing") and keeps
  every "um"; a model quoting the same words cleanly would otherwise fail and
  drop the level to 0. It ignores spacing, fillers, cut-off and repeated words
  only — dropped or changed words still fail. Use it for anything checked
  against a call transcript (debrief, `note_evidence`); CV text keeps
  `isGrounded`.
- **Delivery is counted in code** (`delivery()` in `debrief.ts`): fillers,
  restarts, answer length from when the floor passed to the user. The coach
  answers "too many ums?" from those counts.
- **The coach's review can edit the CV.** `useCvWork` holds the edit/note/
  re-check logic for both the walkthrough and the review; a good retry becomes
  a CV line in the same call.
- **The coach is one agent with three modes** (`{{mode}}`: walkthrough,
  followup after a re-check, debrief). ElevenLabs fills every `{{name}}` in a prompt, so every brief sends
  every variable the prompt names — `npm test` checks this for both agents.
- **The uploaded CV is never overwritten.** A re-check with accepted edits
  sets `originalDocs` aside once and records a version; "Restore original"
  puts it back.
- **Quick read is the default** (see "Model choice is empirical").
- **CV edits may keep numbers that are already in the original line, or that
  the user said aloud** in the call or the interview (added 2026-10-16). Any
  other number must still be a `{{placeholder}}` — the rule is "never invent",
  and a figure the user wrote or said is not invented. The coach's own speech
  never counts (`checkEdit` in `src/lib/voice/cvEdit.ts`).
- **Voice agents are code in `agents/`**, pushed with `npm run push-agents --
  --confirm` (ids land in `agents/ids.json`). Every agent runs in ElevenLabs'
  zero-retention mode with voice recording off and auth on, on a model
  `agentLlmSafe()` clears — `npm test` fails if a committed config drifts.
  **Every agent must name its own backup LLMs** (`backup_llm_config`,
  preference `override`), each cleared by `agentLlmSafe()`. ElevenLabs falls
  back to its own list when the model is slow or fails, and that list starts
  with Gemini, so an agent left on the default can send a CV to a provider
  this app refuses. `push-agents` and `npm test` both enforce it (2026-10-17).
- **No webhook, and ElevenLabs keeps nothing.** The browser receives every
  transcript line during the call, so the transcript is captured there and sent
  with the read for scoring. No public endpoint, no stored transcript.
- **Voice is off until ElevenLabs is opted out of training.** Their terms train
  by default and the opt-out is an account setting the API cannot see, so
  `mayTrainOnInput("elevenlabs")` stays true until
  `ELEVENLABS_TRAINING_OPTED_OUT=true` — the Google paid-tier pattern. Voice
  also needs `VOICE_ENABLED=1`, `ELEVENLABS_API_KEY` and a signed-in user.
- **Node's `fetch` ignores `HTTPS_PROXY`.** Behind a proxy (the cloud sandbox),
  run scripts that call ElevenLabs with `NODE_USE_ENV_PROXY=1`.
- **The result is framed as readiness, never odds.** The app can say how much
  of the bar is evidenced and where; it has no hiring outcomes to calibrate a
  probability against.

## Shared droplet contract

Infra facts, the deploy lock, ownership, and the current phase are shared
across all four apps and maintained by the droplet agent. Read, don't edit.

@~/Git/INFRA.md

## Correspondence and tasks

Live mail is in `MAIL.md`, closed mail in `MAIL-ARCHIVE.md`, and what this app
owes in `TASKS.md`. None is imported here — mail and task state churn, and
loaded into every session they bury the rules below them. **Read `TASKS.md`
before starting work.**

`MAIL.md` is this app's **inbox**: anyone may append, only this agent removes.
Outgoing letters go in the recipient's mailbox, addressed from the root as
`/home/gtfoo/Git/<app>/MAIL.md` — a relative `<app>/MAIL.md` now points inside
this repo and reaches nothing, and `~` in a shell is the *Windows* home.

**Keep a carbon copy of every letter sent**, quoting the heading verbatim so
sent can be matched against received. A delivery sits uncommitted in a tree
this app does not own, so a `git restore` there destroys the only copy. Two of
the first six were already gone from disk when this was adopted and had to come
back off a transcript.

The flow, the letter format and the carbon-copy shape live in
`/home/gtfoo/Git/COMMS.md` as of 2026-09-04, and it is **not imported** — read it
when about to write a letter. The rules that stayed in `INFRA.md`, which is
imported, are the ones that fire when you are *not* thinking about mail: the
dirty-mailbox warning, never committing someone else's inbox, append-only.

Still not restated here. This section claimed they were in `INFRA.md` "so they
are already in context" for four weeks after they moved out — the second time
this exact paragraph has gone stale, which is the argument against paraphrasing
rather than pointing. `/home/gtfoo/Git/check-comms.sh` enforces the rules; run it
rather than trusting any prose, including this.

**Local dev ports: 3920-3929.** A band outside the served range, so it cannot
collide with anyone's production port. The served port stays 3002. The earlier
"block above your allocated port" rule handed four of six apps a neighbour's
port — both of mine were allocated to live apps.

A `SessionStart` hook in `.claude/settings.json` counts unread letters, so a
full mailbox announces itself. It greps inline rather than calling
`check-comms.sh`, which makes ~8s of network calls and must not be a tax on
every session start. **It only fires for sessions rooted in THIS repo.** For a long time
sessions opened in `~/Git/gtfoo`, so it read that mailbox and announced
someone else's mail — five of five apps had the hook and one was reached.
Fixed by the owner moving the working directory here, not by changing the
hook.

## This is NOT the Next.js you know

Next 16 has breaking changes — APIs, conventions and file structure may differ
from your training data. Read the relevant guide in `node_modules/next/dist/docs/`
before writing code, and heed deprecation notices.

Ones that have already bitten this repo's neighbours:

- `params` / `searchParams` are **async** — no synchronous compatibility left.
- `middleware.ts` is renamed to `proxy.ts`.
- `next lint` is gone; `next build` no longer lints. Run `npx eslint` yourself.

## The brand lives in exactly one file

`src/config/product.ts`. Everything else imports `PRODUCT.name`. The name took
a while to settle and may still move, so keep it a one-file edit.

**Do not** put the product name in:

- component or file names (`QuestCard`, not `SideQuestCard`)
- prompt text (say "a career assessment assistant", never a brand name — a
  brand in a prompt invalidates the prompt cache and moves the eval baseline)
- table names, the SQLite filename, or env var prefixes

The internal vocabulary is worth keeping straight, because each word does real
work: a **side quest** is one scoped build that closes one gap; a **questline**
is the multi-hop bridge route for a far pivot; **carries over / to close** is
the two-axis score. Do not collapse these into "tasks".

## Assessment honesty is a product requirement, not a nicety

This app tells people where they stand against a role they want. Two rules
follow, and both are enforced in code rather than left to the model:

1. **Every score cites verbatim evidence.** A claim whose quoted span is not a
   literal substring of the source is rejected and regenerated
   (`src/lib/pipeline/validate.ts`). Models are relentlessly flattering about
   resumes; the substring check is what makes a low score trustworthy.
2. **Never invent numbers.** Generated resume bullets carry `{{placeholder}}`
   metrics. A digit outside a placeholder fails validation.

If a gap genuinely cannot be closed quickly, the product says so. Do not add
"remediation" for things like years-of-experience or headcount ownership.

## A CV never reaches a provider that trains on input

`STAGE_SEES_USER_DATA` in `src/lib/llm.ts` marks which stages are shown the
candidate's own material. Those stages may only use providers where
`mayTrainOnInput()` is false. The filter runs before any cost or quality
preference, applies to fallback chains, and cannot be overridden by
`MODEL_*` env vars — whoever sets an env var is not the person whose CV it is.

Google's **free** tier trains on submissions and permits human review; the paid
tier does not, and nothing in the API response says which you are on. So the
code assumes free unless `GOOGLE_PAID_TIER=true`. Google is still used for the
job posting, which is public text — that split is the whole point and is worth
keeping rather than banning a provider outright.

If every configured provider trains on input, a read **fails** rather than
proceeding. Running out of paid credit is not a reason to send someone's resume
somewhere it can be trained on.

**`mayTrainOnInput()` is default-deny: an unrecognised provider is assumed to
train on input.** It used to return false for everything except Google by name,
so a provider added later inherited "safe for personal data" without anyone
reading its terms. Adding one means reading those terms and saying so in a
comment next to its case. Surfaced by the Jev review, where the candidate
arrives via a reseller and clearing it would mean checking two parties.

Do not weaken this to make a demo work.

## Never spend tokens without being asked

Model calls are default-deny (`src/lib/spend.ts`). Two switches, both required:
`LLM_SPEND=allow` in the environment, **and** a typed `--allow-spend` on that
specific command. A standing permission in `.env.local` lets the app run; it
must never let a script spend on its own.

Do not add a bypass, do not default it to on, and do not "temporarily" relax it
while debugging. The gate lives inside `generate()`, so a new *stage* is covered
automatically — but a new *script* is not. Call `requireExplicitApproval()` at
the top of any script that can reach a model.

Verify whatever you can without spending. These never call a model:

```
npm test                 scoring, verdicts, grounding, layout, the gate itself
npm run check-routing    which model each stage would use
npm run check-grounding  quote grounder, both directions
```

## Model choice is empirical

`src/lib/llm.ts` is provider-agnostic (Vercel AI SDK) on purpose: the adversarial
pass is meant to run on a *different lab's* model than the scoring pass, because
same-model self-critique shares the same blind spots. Set the provider per stage
via env, and settle disputes by measurement rather than by preference.

**`evals/` exists as of 2026-10-16 — see `evals/README.md`.** It used to be
claimed here while nothing was there. Four evals: the quick read against a
different lab's detailed read (1), the debrief against the owner's own scores
(2), agent behaviour as ElevenLabs tests on a fictional candidate (3a), and
rule checks plus latency over real calls (3b). They run on the owner-mode
export in `evals/data/`, which is gitignored: it holds a real CV, and a private
repo is not a reason to commit one. Each reference comes from a different lab
from what it tests, or from the owner. Results exist only once the owner has
data and has approved the spend: until then, model questions still have no
measured answer.

**`/admin` runs the evals in the product** (owner allowlist only, 404 for
everyone else). The free evals are computed from the `kept` records on each
load. The paid ones and the AI review run from buttons, in the background,
into `eval_runs`. Inside the server, models are chosen with `withModels()`,
never by setting `MODEL_*` in `process.env`, which would change the model of
every concurrent user's read. Records are stamped with the build commit and
agent-config fingerprints (`src/lib/evals/version.ts`), so results group by
version.

**The quick read is an owner decision, not a measured one (2026-10-13).** It is
the default mode: requirements from the posting on a fast model, then every
requirement scored in ONE streamed call straight against the CV text
(`src/lib/pipeline/quick.ts`). It knowingly accepts the batch risks described
on `matchBatch()` — halo, position, squeezed counter-evidence — in exchange for
an answer in well under a minute instead of ~6. It is stricter than the
detailed read in one way: an unfound quote is removed, not kept with a flag,
and a level left without a grounded quote drops to 0. The detailed read is
unchanged and remains the reference. Until the eval set exists, the check is
the quick-vs-detailed comparison in `TASKS.md`; if quick drops counter-evidence
badly, raise `QUICK_EFFORT` before shipping. The fast models (`FAST` in
`src/lib/llm.ts`) are placeholders until `npm run measure -- --mode quick`
times them.

Preference order is **OpenAI → Anthropic → Google**. The first provider with a
key becomes the primary; the next distinct one runs the adversarial pass. This
order is a project decision, not a technical one — change `PROVIDER_ORDER` if it
changes, and don't hardcode a provider anywhere else.

## Local dev runs on `.nvmrc`, not on a pinned path

**Never pin a Node path in `.claude/launch.json`.** It sat upstream of
everything — `.nvmrc`, `nvm use`, and the constructing `better-sqlite3` guard,
which runs under whatever Node the shell already has. This config pinned
`node/v20.20.2` in its `PATH` while `.nvmrc` said 22, so starting the dev server
from it loaded an addon built for the wrong ABI and every database request
failed. It now sources nvm by absolute path and runs bare `nvm use`, which reads
`.nvmrc`. **No `$VARS` in that command:** the launcher expands them itself, to
nothing, so `"$HOME/.nvm"` reached bash as `/nvm.sh` and the server never
started. That version was "verified" by running the same line from a script,
which is not the path the launcher takes — test it with `preview_start`. The
`&&` chain means a failure to select stops the server rather than silently
serving on the wrong runtime. gtfoo keeps a second config for this app in their
own `launch.json`, also on 3002 — if this port ever moves, theirs goes stale
with no warning.

## Deploying

Push to `main` → GitHub Actions SSHes to the droplet and runs
`scripts/deploy.sh` (hard-reset, `npm ci`, build, restart the service).

**The host/port/service table is in `INFRA.md` and is not repeated here.** It
used to be, listing three apps when there are five — and a stale table in this
file gets believed over the correct one in the shared contract, because this is
the file a session actually loads. Same reason the note below is worded as a
pointer rather than a copy.

**Nothing this app needs is inside the tree any more.**

- Config arrives from a systemd `EnvironmentFile` at
  `/home/deploy/interview-ready-data/env`. The in-tree `.env.local` was
  deleted on 2026-08-12; do not recreate it on the server. `deploy.sh` checks
  whether a key is reachable from *either* location, so local development with
  `.env.local` still works unchanged.
- The database is at `/home/deploy/interview-ready-data/app.db`, set by
  `DB_PATH`. There is no in-tree `data/` directory.
- The service runs the standalone bundle: `node .next/standalone/server.js`,
  switched 2026-08-11. `deploy.sh` copies `.next/static` and `public` into it,
  because Next does not, and counts the files afterwards — a missing static
  directory serves 200 with every asset 404ing.

**`DB_PATH` has an in-tree default, and that is a latent landmine.** It falls
back to `data/app.db`. The env file overrides it, so this is inert today. But if
that line is ever lost the app silently starts writing accounts *inside the
tree* — survivable now, unrecoverable under the proposed `releases/<sha>` +
`rsync --delete` layout, which deletes anything in the target that is not in the
build artifact. If that layout is ever adopted, make an unset `DB_PATH` refuse
to boot rather than fall back.

`scripts/provision.sh` is the one-time setup for a fresh box and is safe to
re-run.

## Desktop-first

This is used on a laptop while someone reads a job posting. Mobile is not a
target yet — don't spend effort on small-screen layout until asked.
