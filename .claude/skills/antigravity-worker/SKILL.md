---
name: antigravity-worker
description: Use when delegating spec, plan or implementation work on Zenc to the Antigravity CLI (agy), the executor that replaced the Worker Zenc session, or when reading, reviewing or resuming an agy run
---

# Antigravity as the worker

## Overview

`agy` (Antigravity CLI, `~/.local/bin/agy`, logged in) writes the code; Claude plans, briefs, reviews and checks. It spends Google's quota, not Claude's.
**Never trust its result: `status: SUCCESS` with exit 0 also means "my first command was denied and I did nothing".** Read the denials and the
stderr, read the diff, and run the checks yourself.

The flow stays the one in memory (`feedback_spec_then_plan`): we debate → agy writes the spec against the code → I review → agy plans → agy
implements task by task, failing tests first → I review, run the gates, push and open the PR with Auto-fix → the user tests → merge on the user's word.

## Running it

`run.sh` (next to this file) starts agy in the background, in the worktree it is called from, and waits. It writes `<name>.json` (result) and
`<name>.err` into the output directory, then prints the summary: status, turns, time, tokens, denied actions, the end of stderr, `git status`.

```bash
# from a worktree made for the task (git worktree add -b <branch> .claude/worktrees/<dir> origin/main), with node_modules in place
.claude/skills/antigravity-worker/run.sh <out-dir> <name> <brief-file> <model> '<allow-json>' [conversation-id]
```

- **Worktree:** always a new one per task, so agy never sees another session's files. `cp -al <other-worktree>/node_modules .` is enough when
  package-lock.json is the same; otherwise `npm ci`.
- **Model:** `gemini-helium-high` for specs, plans and database work; `gemini-helium-medium` for routine work (screens, texts, tests).
  `claude-opus-5-5-medium` has a separate but SMALL quota ("Claude and GPT models"): one spec (3 runs, ~600k tokens) took the whole 5-hour
  limit and half the weekly one. Keep it for a short, critical review. List: `agy models`. Quota: `agy usage --json`.
- **Resume / correct:** pass the `conversation_id` from the JSON as the last argument, with a new brief that says what to fix.
- **Never** `--dangerously-skip-permissions`. `--settings` applies to that run only.
- **Never edit `run.sh` while a run is going**: `sh` reads the script as it runs, and the summary breaks.
- **Several plan tasks per run** (one plan part) is fine: commit once per part after the review, with the task list in the message.

## Permissions (learned the hard way)

- Rules are **prefix** matches: `command(npx supabase test db)` allows `npx supabase test db supabase/tests/106_x.sql`.
- A command with `;`, `&&`, `|`, a `cd` or an inline env var (`FOO=1 npx …`) does not match and is **denied**. Every brief must say:
  "ONE command per call: no cd (you are in the worktree), no pipes, no ;, no &&, no inline env vars. Use your file tools to read and write files."
- Always allow the read-only tools too, or it stalls: `cat`, `head`, `tail`, `ls`, `grep`, `find`, `wc`.
- `--sandbox` is not a wall: when an **allowed** command fails in it (e.g. `EROFS` writing `~/.supabase`), agy reruns it outside the sandbox
  by itself. The allow list is the real gate: keep it to the exact commands the task needs.
- Inside the sandbox `git` fails in a worktree (the main `.git` is outside it): git status/diff, commits and pushes are always mine.
- Commands that need env vars (`npm run e2e:export`, `expo export` with Supabase vars) cannot be allowed: I run them.
- **A path with parentheses** (`app/(owner)/...`) in a shell command is always denied. Briefs say: read and edit those with the file tools.
- **agy stops at the first denial** and returns an empty response. Find the command in its transcript, then resume with `--conversation`:
  `~/.gemini/antigravity-cli/brain/<conversation-id>/.system_generated/logs/transcript.jsonl` (steps with `"status": "ERROR"`).
- **Reads outside the worktree are denied too** (since 1.6.x agy tries its own `~/.agents/skills/...` first, and that ends the run in seconds).
  Every brief says: "Read nothing outside the worktree (no skill files) except the folders named here."
- Docker and psql are never allowed: `scratch-db.sh` (below) gives it what it needs on a copy of the database.

| Need | Allow prefix |
|---|---|
| types / lint / unit tests | `npx tsc --noEmit`, `npx eslint .`, `npx jest` |
| database work (a copy, see below) | `.claude/skills/antigravity-worker/scratch-db.sh` |
| dependencies | `npm ls`, `npm explain`, `npm view`, `npm update`, `npm install` |

Playwright: agy writes the specs and type-checks them; I run them (they need the static export with env vars, see `verify.yml`).

## The database: a scratch copy, never `db reset`

`scratch-db.sh` keeps `zenc_scratch`, a copy of the local dev database in the same container (4 s to make), so a new migration can be applied,
changed and applied again. `npx supabase db reset` is never run: it wipes the dev data.

- `reset` (fresh copy at the dev database's migration), `up` (apply the worktree's new migrations), `test [files]` (pgTAP; no file = all),
  `sql "<query>"`, `file <path.sql>` (rollbacks, prechecks), `fresh` (dump the dev database again).
- **The whole suite, every time:** `reset`, `test` (baseline), `up`, `test`, and compare the failing files. agy tends to run only the files
  of the task; on 0119 that hid 7 broken files, two of them real bugs.
- The dev database must hold no data the new migration refuses (0119 stopped on a duplicate left by a manual test): fix the dev data first.
- At the end, I apply the migration to the dev database (`npx supabase migration up`) for the user's test.

## The brief

A brief is all agy knows: it has no memory of the project between conversations. Write it to a file, in English, with:

1. **Context:** stack in one line; the spec/plan path in the repo and the task number; the files to read first.
2. **Task:** what to change, file by file; what must not change.
3. **Done when:** the exact commands it must run and see pass, failing test first.
4. **Project rules** (copy them):
   - Code, comments, commits, specs in English; UI text in pt-BR, with es and en kept in step.
   - Tests first: write the test, see it fail, then the code.
   - A made-up password in a test is a named constant whose name does not contain "password" (lint enforces it; GitGuardian flags it).
   - A failing pgTAP file is never "known": compare with main.
   - Tests that check a screen after a render wait for every query.
   - Simplest thing that works; no new dependency without asking.
   - Do not commit, push or run git commands that change anything.
5. **Permissions line** (above) and **report:** what changed and why, the result line of each check, anything questionable, every denied command.

Keep one brief per plan task. Big tasks time out: `--print-timeout` is 25 minutes in `run.sh`.

## My review, every run

1. `denied_actions` empty? stderr clean? If not, find the command and resume with the permission line or a wider allow.
2. `git status` and the whole diff: only the files the brief allows; no edits to tests to make them pass.
3. Run the checks myself (tsc, eslint, jest, the pgTAP files, `npm run e2e:export`) and compare with what it reported.
4. Read its "questionable" list: those are product decisions for the user, never silent fixes.
5. Then commit (Co-Authored-By line), push, PR with Auto-fix, and tell the user what it did and what I checked.

Two failed runs on the same task, or a fix of a few lines: do it myself.

## Several agents at once

Worth it when a plan splits into parts that share NO file. Otherwise one agent: the parts wait for each other anyway.

1. **Step 0, mine or one short run:** shared contracts committed on the base branch (types, texts, routes, stubs). Also write down what only
   shows at the seams: **query keys, test IDs, URL params, who shows the toast, which old test mocks may change**. Every bug found while joining the
   first time came from a contract that was missing.
2. **One worktree, branch and fresh conversation per part**, each brief with its own list of files. A fresh conversation is far faster than a long
   resumed one. Step 0's node_modules are linked with `cp -al`.
3. **Review by another agent**, fresh and read-only, with the diff, the author's report and a focus written for that part. Use
   `gemini-helium-xhigh`: two reviews by `claude-opus-5-5-medium` took its whole 5-hour quota. Say in the brief that only the listed commands exist.
4. **I rule on each finding** (accept, reject, simplify), then the author's conversation gets the fixes.
   When the same finding comes back in several parts, fix it once in the shared base and merge the base into every part.
   A refused grep pattern (`|`, parentheses) or a test that never ends (mocks that return a new object on each render) can stop a run: say both in the brief.
5. **I join the parts** and run everything on the result: Jest, types, lint, pgTAP against the baseline, the whole Playwright suite, both roles on
   screen. Agents never run Playwright, and that is where the last real bug was.

## Measured (pilots of 2026-12-22)

| Task | Model | Time | Cost | Result |
|---|---|---|---|---|
| Dependabot alerts, overrides (PR #162) | gemini-helium-medium | 4.5 min | ~2% of weekly Gemini | right, well argued |
| pgTAP table of name cases | gemini-helium-medium | 40 s | <1% | right, flagged 3 questionable cases |
| One phone spec (0119) | claude-opus-5-5-medium | 12 min, 3 runs | 50% of the WEEKLY Opus quota | very good, found 2 real gaps |
| One phone plan + code, 15 tasks | gemini-helium-high | ~1 h of runs, 8 resumes | ~10% of weekly Gemini | good; stopped on a real design flaw instead of faking it; missed 7 broken old tests until told to run everything |
| Clients screens, 4 agents in parallel, each reviewed (2026-12-30) | gemini-helium-high, reviews xhigh | 23 min of waiting for 51 min of agent time | ~4% of weekly Gemini + 50% of the weekly Claude quota (2 reviews) | good; reviews found 2 real bugs the tests missed; 1 more only in Playwright |
| Actions, warnings and day picker, 6 agents in parallel, each reviewed (2026-12-30) | gemini-helium-high, reviews xhigh | spec 4 min, plan 5, base 4, parts 7, reviews 3, fixes 7; one part lost 25 min to an endless test | ~7% of weekly Gemini up to the first reviews | good; reviews found ~25 real problems no test caught; joining gave no conflict, 3 of 465 browser tests to adjust |
