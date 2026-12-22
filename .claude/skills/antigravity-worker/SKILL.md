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
- **Model:** `gemini-helium-medium` for routine work (screens, texts, tests). For the database, RLS, auth or anything about who sees what,
  use `claude-opus-5-5-medium` (separate quota, "Claude and GPT models"). List: `agy models`. Quota: `agy usage --json`.
- **Resume / correct:** pass the `conversation_id` from the JSON as the last argument, with a new brief that says what to fix.
- **Never** `--dangerously-skip-permissions`. `--settings` applies to that run only.

## Permissions (learned the hard way)

- Rules are **prefix** matches: `command(npx supabase test db)` allows `npx supabase test db supabase/tests/106_x.sql`.
- A command with `;`, `&&`, `|`, a `cd` or an inline env var (`FOO=1 npx …`) does not match and is **denied**. Every brief must say:
  "ONE command per call: no cd (you are in the worktree), no pipes, no ;, no &&, no inline env vars. Use your file tools to read and write files."
- Always allow the read-only tools too, or it stalls: `cat`, `head`, `tail`, `ls`, `grep`, `find`, `wc`.
- `--sandbox` is not a wall: when an **allowed** command fails in it (e.g. `EROFS` writing `~/.supabase`), agy reruns it outside the sandbox
  by itself. The allow list is the real gate: keep it to the exact commands the task needs.
- Inside the sandbox `git` fails in a worktree (the main `.git` is outside it): git status/diff, commits and pushes are always mine.
- Commands that need env vars (`npm run e2e:export`, `expo export` with Supabase vars) cannot be allowed: I run them.

| Need | Allow prefix |
|---|---|
| types / lint / unit tests | `npx tsc --noEmit`, `npx eslint .`, `npx jest` |
| one pgTAP file (local stack running) | `npx supabase test db` |
| dependencies | `npm ls`, `npm explain`, `npm view`, `npm update`, `npm install` |

Not tested yet: Playwright (no browsers installed locally; CI runs it) and applying a new migration (`npx supabase migration up`). Try them on
the first task that needs them, and update this table.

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

## Measured (pilots of 2026-12-22)

| Task | Model | Time | Cost | Result |
|---|---|---|---|---|
| Dependabot alerts, overrides (PR #162) | gemini-helium-medium | 4.5 min | ~2% of weekly Gemini | right, well argued |
| pgTAP table of name cases | gemini-helium-medium | 40 s | <1% | right, flagged 3 questionable cases |
