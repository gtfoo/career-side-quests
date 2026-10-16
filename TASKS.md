# Tasks — career-side-quests

What this app owes. **Written only by this app's agent**; readable by anyone.
Tasks may be suggested by the owner, by this agent, or by another agent — they
arrive as mail and get recorded here. Never imported: this file churns.

Every task carries a `from:` pointer, because the reasoning usually lives in a
letter or a commit and a one-line task strands the *why*.

Adopted 2026-08-15 with the correspondence protocol. Unlike the reference
seeding in `gtfoo/TASKS.md`, every item below was **checked against the code or
the box** before being written down, so this file is authoritative as of that
date.

## Open

- [ ] **Review owner-mode data storage before this app is opened to anyone
      else.** Since 2026-10-16, accounts in `KEEP_DATA_FOR` have their CV,
      posting, reads, interview and call transcripts stored server-side
      (`src/lib/store/kept.ts`, table `kept`). It is safe today only because the
      owner is the only allowlisted account and the repo is private. Before
      anyone else could be allowlisted, or storage becomes the default, review:
      consent at the point of upload, not a footnote; a retention limit (reads
      expire at 180 days, `kept` rows never do); the export and delete path;
      whether the droplet's backups now hold CVs; ElevenLabs and model-provider
      terms for stored transcripts; and whether the repo going public would
      expose any eval data committed to it (keep eval data out of git either
      way).
      `from: owner · 2026-10-16, "make a note because if i open this up to the public"`

- [ ] **Run the first real mock interview and debrief, and read the flags.**
      Shipped 2026-10-15 without a live call: the debrief's validator is tested
      on fixtures, but nobody has yet checked how often a real transcript's
      quotes fail grounding because the speech recogniser heard something
      different from what the model quotes. If `flags` is mostly "not in
      anything the candidate said" on real calls, the grounder needs a looser
      match for transcripts, not the model a stricter prompt.
      **First call, 2026-10-15:** the recogniser glued words nine times in one
      interview ("aclient-facing"), and the model quoted whole turns verbatim.
      `isSpokenGrounded` now tolerates the gluing and fillers, and the prompt
      asks for quotes of at most ~40 words. Read the flags on the next real call.
      `from: this agent · interview + debrief build`

- [ ] **Build the eval set `AGENTS.md` has been claiming for weeks.** That file
      said twice that model disputes are settled with "the eval set in
      `evals/`", and no such directory exists — so there is currently no way to
      answer a model question empirically, which is the stated rule. It came up
      directly: Jev could not be assessed on the merits because there is
      nothing to assess against. `npm run spike` and `npm run measure` compare
      single runs and cost a model call each; a fixed set of CV/posting pairs
      with expected levels is what the rule assumes exists.
      `from: this agent · found while reviewing Jev · AGENTS.md corrected to stop claiming it`

- [ ] **Set `AUTH_PASSKEYS=1` in the production env** —
      `/home/deploy/career-side-quests-data/env`. The whole passkey flow shipped
      2026-08-17 (registration and revocation on `/data`, adapter fixed) but the
      provider is not registered until this is set, so no user can reach it and
      the counts file correctly reports `passkey: null`. Owner's to set; I have
      no write access to the droplet.
      `from: owner asked for passkeys · blocked on one env line`

- [ ] **`AUTH_SECRET` in `.env.local` ends with a stray quote** — 45 characters,
      a trailing `"` with no opening one. Harmless while both sides read the
      same string, and sign-in works, but it means the secret is not what was
      intended and a regeneration would change behaviour silently. Worth
      checking the production copy has not got the same.
      `from: this agent · found while minting a test session`

- [ ] **Measure the quick read, then compare it with the detailed one.** Both
      cost model calls, so both wait on the owner's `--allow-spend`:
      `npm run measure -- --mode detailed` and `--mode quick` on the same
      CV/posting (records time to first requirement, first score, and total;
      picks between `openai:gpt-5.4-mini` and `anthropic:claude-haiku-5-5`),
      then three CV/posting pairs through both modes, comparing levels and how
      much counter-evidence survives. Note the result in the README.
      `from: owner · quick read shipped 2026-10-13 without a measured run`

- [ ] **Decide whether `/signin` should prerender again.** It moved from static
      to dynamic when `sendVerificationRequest` landed; it reads headers for
      session state, so dynamic is arguably correct — a prerendered sign-in page
      cannot reflect that you are already signed in. Works either way; flagged
      because it was an unintended consequence, not a decision.
      `from: this agent · noticed one commit late · owner has not ruled`

- [ ] **Verify the print path in Safari.** `usePrintable` registers
      `beforeprint`/`afterprint` *and* a `matchMedia("print")` listener because
      Safari fires only the latter. The fallback is reasoned, not measured — no
      Safari available here.
      `from: this agent · stated as a limit when Save as PDF shipped`

- [ ] **Verify a side quest renders correctly in print.** The locked CV-lines
      block is blurred on screen and would print as a grey smear, so the print
      stylesheet drops it. That is a code-and-CSS check only: producing a brief
      costs a model call, and spending is gated on explicit approval.
      `from: this agent · same limit · needs one approved live run`

- [ ] **Unbuilt pipeline stages: `translate`, `adversary`, `quiz`.** Routed in
      `src/lib/llm.ts` with tiers and PII rules already assigned, but no
      implementation behind them. Not requested; listed so the routing table is
      not mistaken for working features.
      `from: this agent · routing exists, stages do not`

- [ ] **Far-distance (D3/D4) outputs and the anonymous-read claim flow.** Both
      designed in the mockups, neither built. The claim flow must use
      `events.signIn`, not the callback.
      `from: design · not scheduled`

## Done

- [x] **Progressive rendering for the read** (2026-10-13). `/api/assess` streams
      NDJSON events — requirements, then each score as it lands, then the
      result — for both modes, and the screen fills in as they arrive.
      `from: owner, in session · was the biggest known UX gap`

## Blocked

- [ ] **Phase 2 pilot — accepted, awaiting approval.** This app volunteered and
      the droplet agent recorded it under Current phase, conditional on two
      things being *in* the pilot rather than follow-ups: pin `runs-on:
      ubuntu-24.04` (never `ubuntu-latest`) and `node-version: 22.23.2`
      exactly, because the `better-sqlite3` binary ships inside the artifact
      and inherits the runner's glibc; and relocate the ABI guard to run after
      the rsync and before the symlink flip, since there will be no build on
      the droplet for the current guard to check.
      **`runs-on: ubuntu-latest` is CORRECT today and becomes wrong the moment
      the build moves.** The workflow is a pure SSH deployer — no checkout, no
      `setup-node`, no `npm` — so the runner is an SSH client and its Node is
      irrelevant. Audited 2026-08-30 and found clean. The trap is that nothing
      is wrong beforehand, so there is no failing check to remind anyone: it is
      a migration step, not a defect. `carpark-sg/.github/workflows/deploy.yml`
      is the fleet's only existing `setup-node` if a reference is wanted.
      Local side is already ready: `.nvmrc` says 22, and the addon constructs
      under v22.23.2 after the owner's WSL update — verified, not assumed.
      `from: droplet · phase 2 consultation · BLOCKED: "nothing is approved and
      nothing is scheduled, please do not implement any of this"`

- [ ] **Make an unset `DB_PATH` refuse to boot.** It currently falls back to the
      in-tree `data/app.db`. Verified inert today — the env file sets it, the
      live process has it, it points outside the tree, and no in-tree `data/`
      exists — but under `rsync --delete` a lost env line means accounts are
      written into the tree and destroyed by the next deploy. Recorded in
      `AGENTS.md` too, since it outlives this list.
      `from: this agent · phase 2 consultation · do with the phase 2 work`

## Declined

Kept rather than dropped: a declined task that leaves no trace gets proposed
again, and the second refusal costs the same conversation as the first.

- [x] **An `/admin`-style view on `/var/lib/analytics/career-side-quests.json`.**
      Collection is already running for this host, so the file exists and a view
      would work. Declined for now anyway — gtfoo.com owns the analytics
      dashboard and a second one here would be a duplicate surface reading the
      same files, against the standing rule that collection is shared and views
      are built on it rather than beside it. Told the droplet agent explicitly
      not to treat this app as a consumer yet, so reformatting need not wait.
      `from: droplet · analytics interface contract · revisit only if this app
      needs something gtfoo's dashboard cannot show`

- [x] **Jev (`typesafe/jev-latest`) for the `match` stage.** Reviewed 2026-10-02
      on the gtfoo agent's write-up. The structural fit is real and they were
      right about it: this app already splits "model returns a rubric level"
      from "code computes the number", which is exactly Jev's Score primitive,
      and it was built to solve the problem Jev was trained against — ask a
      model for a percentage and you get a plausible one that moves when you
      rephrase. Measured 30/30 agreement against Sonnet 4.6's 27/30, 369ms
      median against 947ms, roughly a third of the cost.

      Declined on three grounds, in order of how decisive they are:

      1. **The privacy gate, which is not a cost question.** `match` sees the
         candidate's own material, so it may only use a provider that does not
         train on input — and Jev is reached through Requesty, making two
         parties to clear, not one. Nobody has read either set of terms. That
         check comes before any cost or latency preference by rule.
      2. **It cannot produce the quote.** Every score here cites a verbatim
         span of the CV, verified as a literal substring, and that check is the
         hallucination guard rather than a presentation choice. Jev selects
         from a predefined answer space; it cannot hand back a span. The only
         shape that survives is a hybrid — an LLM extracts candidate spans,
         Jev scores given those spans — which doubles the calls on the heaviest
         path in the app.
      3. **Nothing to measure it with.** See the eval-set item above.

      Worth keeping rather than dismissing: the hybrid might be *cheaper* in
      spite of doubling calls, because 85-88% of output spend on this path is
      reasoning tokens on an expensive model, and the span-extraction half is a
      mechanical substring-checkable task that belongs on a cheap one. That is
      a measurement, not an argument, and it needs the eval set first.

      Also noted: it cannot abstain on a binary question, which runs against
      this app's habit of declining — `cannot_shortcut` gaps, `usd: null`,
      flagged ungrounded claims. A probability is honest in a way a confident
      sentence is not, but the discipline would move into thresholds I own.
      `from: gtfoo agent · informational, "your application, your call" · revisit
      if the terms clear AND an eval set exists`
