# Voice: coach, mock interview, debrief

A fork of Career Side Quests that adds a voice layer on top of the read. The
read tells you where you stand against a job posting. The voice layer helps
you close the gap: find the evidence your CV leaves out and get it onto the
page, then rehearse saying it to a hiring manager.

**Live:** https://eleven-labs-interview.gtfoo.com

## The flow

```
read ──► coach walkthrough ──► re-check ──► mock interview ──► debrief ──► coach review
 │         (CV edits,           (same bar,     (hiring manager)   (scored in    (retry the weak
 │          noted evidence)      levels move)                      code)         answers out loud)
 └─ "What decides this application": the two requirements that move the outcome most
```

1. **Read.** The posting becomes requirements, and every requirement gets a
   level from 0 to 3 with a verbatim quote behind it. The quick read is the
   default and is built to answer in under a minute.
2. **Coach walkthrough.** The coach starts with the two requirements that
   decide the application, the same two the screen leads with. For each one it
   asks what you have actually done. CVs undersell, and the best evidence is
   often not on the page. When you describe real work, the coach does two
   things:
   - It notes your exact words. They appear on screen and you tick the ones to
     keep.
   - It proposes a CV edit. The edit appears in place on your CV, with Accept
     and Reject buttons.
3. **Re-check.** Accepted edits and ticked statements are scored against
   *the same requirements*, so the comparison is like for like. The screen
   shows what moved ("moved from Partly there").
4. **Mock interview.** One hiring manager, who also covers what a recruiter
   screen would: background, motivation and logistics. It probes the decisive
   requirements hardest, and it also asks about your strongest one.
5. **Debrief.** What you said is scored against what your CV shows, with your
   own words quoted and timestamped. The top three things to practise are
   ranked first.
6. **Coach review.** The same coach gets the debrief, the delivery counts and
   the transcript. It goes through the weak answers, has you try each one
   again out loud, judges the retry against the requirement, and turns a good
   answer into a CV line in the same call.

## Agents

| Agent | Model | Voice | Tools |
|---|---|---|---|
| Coach (`agents/coach.json`) | Claude Sonnet, low reasoning effort | Chris, 1.1× | `focus_requirement`, `propose_cv_edit`, `note_evidence`, `end_call` |
| Hiring manager "Daniel" (`agents/hiring-manager.json`) | Claude Sonnet, low reasoning effort | Daniel, 1.05× | `end_call` |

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

- **The server stores nothing personal.** The read, the CV, edits, noted
  statements, the interview transcript and the debrief all live in the
  browser's local storage. The server sees the CV and transcript only for the
  request that needs them, and keeps none of it.
- **ElevenLabs keeps nothing either.** Every agent runs in zero-retention
  mode with voice recording off. Agents are private (signed conversation
  tokens), and calls require sign-in. There is no webhook: the browser already
  receives every transcript line, so the transcript is captured there.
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

**Not measured yet:**

- quick-read wall-clock time;
- quick-vs-detailed agreement;
- the debrief's agreement with a human scorer.

Each needs paid model calls, which this project never makes without the
owner's explicit approval. They are listed in `TASKS.md`.

## Limitations

- **No eval set.** Model choices so far are owner decisions, not measured
  ones.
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
