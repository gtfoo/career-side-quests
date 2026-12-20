# Voice: coach, mock interview, debrief

The voice layer on top of the read (built in the eleven-labs-interview fork,
merged back 2026-12-20). The
read tells you where you stand against a job posting. The voice layer helps
you close the gap: find the evidence your CV leaves out and get it onto the
page, then rehearse saying it to a hiring manager.

**Live:** https://career-side-quests.gtfoo.com (invite-only: `VOICE_ALLOWED_FOR`)

## The flow

```
read ──► mock interview ──► debrief ──► coach review ──► re-check ──► interview again
 │         (Sarah, the          (scored     (answers AND CV:     (same bar,
 │          hiring manager)      in code)    retries, CV edits)   levels move)
 └─ "What decides this application": the two requirements that move the outcome most
```

The interview comes first (owner's call, 2026-10-15). It finds what the CV
leaves out under real pressure, and the debrief already compares what was
said with what the CV shows. So one coaching session afterwards can work on
the answers and the CV together. An earlier design put a coach walkthrough
before the interview; it is kept as a secondary path, for anyone who has not
applied yet. On a **long shot** it leads, because there the CV is the
problem and an interview is mostly practice at hearing no.

1. **Read.** The posting becomes requirements, and every requirement gets a
   level from 0 to 3 with a verbatim quote behind it. The quick read is the
   default and is built to answer in under a minute.
2. **Mock interview.** One hiring manager, Sarah, who also covers what a
   recruiter screen would: background, motivation and logistics. She probes
   the decisive requirements hardest, and also asks about your strongest one.
3. **Debrief.** What you said is scored against what your CV shows, with your
   own words quoted and timestamped. Delivery is counted: fillers, restarts
   and answer length. The top three things to practise are ranked first.
4. **Coach review.** The coach gets the debrief, the delivery counts, the
   transcript and your CV. In order, it:
   - puts on your CV what you said but it doesn't show;
   - has you retry the weak answers out loud, judging each one against the
     requirement;
   - checks what decides the application.
5. **Re-check.** Accepted edits and ticked statements are scored against
   *the same requirements*, so the comparison is like for like, and the
   screen shows what moved. The interview is then the next step again.

**Secondary: the coach walkthrough.** The walkthrough starts from the read
alone, on the two requirements that decide it. It finds the evidence your CV
leaves out, notes your exact words, and proposes CV edits in place. After a
re-check it follows up rather than starting over.

## Agents

| Agent | Model | Voice | Tools |
|---|---|---|---|
| Coach (`agents/coach.json`) | Claude Sonnet, low reasoning effort | Chris, 1.1× | `focus_requirement`, `propose_cv_edit`, `note_evidence`, `end_call` |
| Hiring manager "Sarah" (`agents/hiring-manager.json`) | Claude Sonnet, low reasoning effort | Sarah, 1.05× | `end_call` |

The agents are code. `npm run push-agents -- --confirm` creates or updates
them and records their ids in `agents/ids.json`.

The coach is a single agent with two modes, set by the `{{mode}}` variable:

- **walkthrough** runs on the read;
- **debrief** runs on an interview.

One agent keeps the voice and the relationship the same across both calls.

All three client tools are handled in the browser, and **plain code decides
what reaches the screen**:

- **`focus_requirement`** scrolls the requirement under discussion into view,
  so the screen follows the conversation.
- **`propose_cv_edit`** is rejected unless the original line is really on the
  CV and the rewrite adds no new numbers. A figure the user has not given must
  be written as a `{{placeholder}}`. The rejection reason goes back to the
  agent, so it can fix the edit and try again.
- **`note_evidence`** is rejected unless the quote matches something the
  *user* said in this call. A paraphrase by the coach is not accepted.

## Decisions worth knowing

- **One interviewer, not a recruiter followed by a hiring manager.** The
  original design handed off between two agents. Collapsing them removes the
  point where the plan could be lost between agents, and it is closer to a
  first-round call at a small company.
- **The interview plan is fixed before the call** (`interviewPlan()` in
  `src/lib/voice/brief.ts`). The same read always produces the same plan, and
  the debrief scores exactly the requirements that were asked about. Anything
  the interview did not reach is shown as "not reached", not as a failure.
- **The debrief is judged by a model and checked by code**
  (`src/lib/pipeline/debrief.ts`). The model gives each requirement a level
  and quotes the user's turn. Code then applies these rules:
  - A quote must come from the *candidate's* turns. A model reading a
    transcript will happily cite the interviewer's own summary, which proves
    nothing.
  - A quote cited to the wrong turn is moved to the turn it actually came
    from, so the timestamp shown is true.
  - A short reply that agrees with the interviewer ("Yes, that's right") is
    capped at level 1. Agreeing is not demonstrating.
  - A level above 0 needs a surviving quote.
- **Spoken quotes get a spoken check.** The speech recogniser glues words
  together ("aclient-facing") and keeps every "um", and a model quoting those
  words cleanly would fail an exact match. Quotes from a call are matched
  ignoring spacing, filler words, cut-off and repeated words — but a word
  left out or changed still fails.
- **Delivery is counted, not judged.** Fillers per 100 words, restarts, and
  how long each answer took from when the floor passed to the candidate. The
  coach answers "do I say um too much?" from the numbers.
- **"Undersold" and "unsupported" are arithmetic, not opinion.**
  - *Undersold*: the CV shows level 2 or more, but the spoken answer reached
    1 or less.
  - *Unsupported*: the spoken answer reached level 3, but the CV shows 1 or
    less.

  Undersold points are practised first: the evidence already exists, it just
  was not said.
- **Readiness, never odds.** The app can say how much of the bar is evidenced
  and where. It has no hiring outcomes to calibrate a probability against, so
  it never gives one.
- **The master CV is never overwritten.** Accepted edits produce a new
  version. The original is kept beside it, and "Restore original" goes back to
  it and re-checks.

## Privacy

- **The server stores nothing personal, except in owner mode.** For everyone
  else, the read, the CV, edits, noted statements, the interview transcript
  and the debrief all live in the browser's local storage. The server sees
  the CV and transcript only for the request that needs them, and keeps none
  of it.
- **Owner mode** (2026-10-16). The owner's account, and only accounts listed
  in `KEEP_DATA_FOR`, keeps reads with their CV and posting text, interviews,
  debriefs and call transcripts on the server. This is what the evals are
  built from. Sign-in is open to anyone, so the allowlist is what makes "only
  me" true rather than assumed. The account page shows what is kept, and
  offers a download and a delete. **Opening the app to the public needs a
  review of this first** (see `TASKS.md`).
- **ElevenLabs keeps nothing either — except for the owner.** The shared
  agents run in zero-retention mode with voice recording off. Agents are
  private (signed conversation tokens), and calls require sign-in. There is no
  webhook: the browser already receives every transcript line, so the
  transcript is captured there.
- **The owner's calls are evaluated by ElevenLabs** (owner, 2026-10-16).
  Zero-retention is per agent, not per user, so the allowlisted owner gets
  their own copy of each agent (`<agent>_owner` in `agents/ids.json`), derived
  in code from the shared config (`src/lib/voice/ownerAgent.ts`) so the
  prompts cannot drift. Those copies keep the transcript for 30 days, record no
  audio, and run ElevenLabs' post-call **success evaluation and data
  collection** from `agents/evaluation/`: eight criteria for the interviewer
  (no mid-interview feedback, no protected characteristics, probes vague
  answers, asks one reflection question, one question at a time, covers the ground, closes gracefully,
  stays in role) and seven for the coach (judges retries against the skill,
  reviews examples with STAR-R, invents no numbers, honest about gaps, follows
  the user, conversational turns, ends with one next step). The judge is GPT-5 — a different lab from
  the Claude agents, checked by `npm test` and by `push-agents`. `/admin`
  shows each criterion's verdict and rationale beside the app's own evals.
- **Voice stays off until ElevenLabs training is opted out.** ElevenLabs
  trains on input by default, and the opt-out is an account setting the API
  cannot see. So `mayTrainOnInput("elevenlabs")` stays true until an operator
  sets `ELEVENLABS_TRAINING_OPTED_OUT=true`.
- **Agent models are gated too.** `agentLlmSafe()` only allows agent models
  whose providers do not train on API input, and `npm test` fails if a
  committed config drifts.
- **The interviewer never asks about protected characteristics.** If the
  posting requires work authorisation, it asks only whether the candidate is
  authorised to work there, never about nationality.

## Quick read vs detailed read

The quick read is two calls:

1. Requirements are extracted from the posting by a fast model.
2. Every requirement is scored in one streamed call, directly against the CV.

It accepts the risks of batch scoring (halo effects, position effects,
squeezed counter-evidence) in exchange for speed. It is stricter than the
detailed read in one way: an unfound quote is removed, not kept with a flag.
See the table in `README.md`.

**Evals are built and not yet run** (see `evals/README.md`). Each needs real
owner-mode data, and evals 1 and 2 also need spend approval. So these are
still **not measured:**

- quick-read wall-clock time;
- quick-vs-detailed agreement;
- the debrief's agreement with a human scorer.

Each needs paid model calls, which this project never makes without the
owner's explicit approval. They are listed in `TASKS.md`.

## Limitations

- **Evals are not yet run.** Model choices so far are owner decisions, not
  measured ones; the eval set exists to change that.
- **The debrief scores one interview.** It does not yet track improvement
  across attempts.
- **Captions are what the speech recogniser heard.** A misheard phrase can
  fail a quote check that a human would pass. The failure mode is
  conservative: a lower level, never an invented one.
- **Desktop-first.** Small-screen layout is not a target yet.

## Next

- **A cross-job evidence bank.** Statements a user has ticked and edits they
  have accepted would be carried into the next posting's read, so evidence is
  found once rather than once per application.
- **Practice history.** The same requirement across several interviews,
  showing whether the answer is getting more specific.
- **Measurement.** The quick-vs-detailed comparison, and a small eval set for
  the debrief built from transcripts scored by a human.

## STAR-R: reviewing examples (owner, 2026-10-17)

Every example answer in the interview is broken into **Situation, Task,
Action, Result and Reflection**, the last being what the candidate learned or
would do differently, so an answer shows judgement and not only an outcome.
The debrief's one model call returns each part in the candidate's own words,
or null; code checks every part with `isSpokenGrounded` against the
candidate's turns and removes any it cannot find, as with every other quote.
STAR-R is coaching, not scoring: the level ladder still decides the level, and
STAR-R appears only for answers that described something (level 2 or 3). The
debrief page shows which parts were there; the coach's review is given each
example's parts, names the one or two that were missing, asks for the whole
shape on a retry ending in the reflection, and never supplies the learning
itself. So that every interview has a reflection to review, the interview plan
has Sarah ask one reflection question ("what did you learn, or what would you
do differently?") right after the candidate's most specific example, once,
without comment, and skipped when time is short.

## Short test round (owner, 2026-10-17)

A full round is about 20 minutes of interview and 15 of review, too long to
try a change. A **Short test round** switch, on the interview page and the
review panel and remembered on the device, runs one question instead: the
requirement that decides the most, a follow-up if vague, the reflection
question, and a close, ended by the page at 7 minutes. The review that follows
covers only the CV and that one question, ended at 10. The same agents serve
both: their pacing is no longer written into the prompts but sent per call as
`{{time_plan}}` and `{{review_plan}}` (`interviewPlan()` and `debriefBrief()`),
and the page enforces the shorter limit itself (`CallClock` with
`endAtLimit`), because the agents' own cut-off is set for the full round. The
debrief scores the one question asked, and the stored interview is marked
`short`.

## check_github: a webhook tool to a third-party API (2026-10-17)

The coach's fourth tool, and the only one that is not the browser. When the
user points to their GitHub ("it's on my GitHub", "check my repo"), the agent
calls `check_github` (`agents/tools/check_github.json`), a **webhook tool**:
ElevenLabs POSTs `{ username }` to `/api/voice/tools/github`, which reads the
public GitHub API through the same `readGithub()` the read uses and returns its
deliberately unflattering summary (each original repository's languages by
share of code, size, recency). The coach says what it shows, including when it
does not support the claim, and helps put real evidence on the CV.

The caller is ElevenLabs, not a signed-in browser, so the route proves the
caller with a shared secret: `VOICE_TOOL_SECRET` on the server, stored once as
an ElevenLabs **workspace secret** by `push-agents` and sent as the
`x-tool-secret` header. The repo holds only the reference (`@secret:voice_tool`)
and, after the first push, the secret's id. Without the secret the route is a
404, because it would otherwise be an open GitHub proxy; it is also rate
limited. Only public data passes in either direction, and nothing is stored.

## Sounding human (owner, 2026-10-17)

Both agents set `tts.model_id` explicitly to **`eleven_v4_turbo`**, ElevenLabs'
default for agents. Eleven v3 Conversational, with expressive mode and audio
tags, was tried the same day and reverted by the owner. Audio tags work only on
v3, so the prompts no longer ask for them and tell the agents that anything in
brackets is read aloud. What makes them sound human is in the words, which any
model speaks: the interviewer uses everyday fillers ("um", "so", "right",
"hmm") about one every turn or two, the odd restarted phrase, "..." pauses and
specific reactions, never inside the question and never as approval; the coach
uses fewer fillers, none in a CV line or anything the user is meant to repeat,
and sounds warm and encouraging through what it says.

## From the first full round (owner, 2026-10-17)

- **A re-check mid-call lost the call.** "Re-check my fit" navigated away while
  the coach was still connected, so the call's `onDisconnect` never ran and the
  review was never saved. Both buttons that leave the page now end the call
  first (`leaveCall` in `useCvWork`), which saves it.
- **The coach remembers the session before a re-check.** Its follow-up brief
  gains LAST SESSION: which session it was, the edits accepted, the statements
  ticked, what the debrief said to practise with its missing STAR-R parts, and
  the coach's own closing lines from that call, kept in the browser
  (`lastCoach`). The follow-up prompt no longer assumes the walkthrough came
  first, which stopped being true when the interview moved ahead of it.
- **The browser's reply timing could not see the wait.** On real calls the
  user's final transcript arrives as the agent starts speaking, so "after
  transcription" read 0.0s for every reply. The mic-based wait now leads
  everywhere, and `/admin` shows ElevenLabs' own record of each owner call:
  why it ended, any error and warnings, the model, and per-metric reply
  timings (median and slowest). That is the authority on where time went.
- **The delay was the LLM.** ElevenLabs' record of the review: ASR ~50 ms and
  TTS ~70 ms per turn, but the coach's model took 8.9 s and 9.3 s on its first
  two turns (its whole prompt, transcript and CV included, read cold) and
  1.8-5.6 s after. Both agents now cascade to a backup after 3 s instead of
  ElevenLabs' default 4, to backups we name (Claude Haiku 5.5, then GPT-5.4
  mini), and `focus_requirement` and `check_github` force a few spoken words
  before the tool runs, so a slow tool turn is not silence.
