---
name: pk-exit
description: Wrap up a session - save files worth keeping, clean up what the session left behind, and write a log to Logs/Sessions/. Run as the last command of a session, before /exit.
disable-model-invocation: true
---

# /pk-exit

Adapted from Pipekit's `/pk-exit`, which only writes the log. This one also keeps and cleans up files.

Work in this order: look, keep, clean, log. Nothing is deleted before the files worth keeping are safe.

Use the main checkout, not a worktree, for the log: the first path in `git worktree list`. Call it `ROOT`, and `STAMP` is the local time as `YYYY-MM-DD_HHMM`.

## 1. Look

- `git status --short` in every worktree, `git stash list`, and `git fetch -q origin`
- Commits not pushed, and open pull requests (`gh pr list`)
- What this session made: scratchpad files, worktrees, branches, servers still running, test databases or database branches
- Live data this session changed

## 2. Keep

Copy anything that would be missed to `ROOT/Logs/Sessions/STAMP_files/`:

- **Backups of live data that was changed.** Always. They may be the only way back
- Scripts likely to be needed again, designs, exports, and research that isn't written down elsewhere

Leave out what can be made again: screenshots of finished work, build output, dependencies.

Never keep `.env` files, keys, tokens or sign-in codes. Look inside a file before copying it. Compare the copies with the originals before going on.

Something the project itself needs belongs in the repo: suggest committing it, and don't commit without a yes.

## 3. Clean up

Only what **this session** made, and only when it is finished with:

- Stop servers this session started
- Remove a worktree with `git worktree remove`, never `--force`
- Delete a branch once its work is in `main`. Use `git branch -d`. If git refuses, check that its pull request merged and that no commits came after, or leave it
- Delete temporary databases or database branches, after checking the name
- Remove scratchpad files that were copied or aren't needed

Leave alone, and list for the user: uncommitted changes, unpushed commits, stashes, and anything another session made or that you aren't sure about. Ask before touching any of it.

Never push, merge, deploy or send anything as part of wrapping up.

## 4. Log

Write `ROOT/Logs/Sessions/STAMP.md`. If it exists, add `_2`. Leave out a section with nothing in it. A short session gets a short log.

```markdown
# Session log: <YYYY-MM-DD HH:MM>

**Topic:** <one line>

## Summary
<2 to 5 sentences: what changed, and whether it is live>

## Shipped
- <hash> <subject>  (PR #<n>, live or not)

## Live data changed
- <what, why, and where the backup is>

## Decisions and findings
1. <what was decided or learned, and why>

## Not checked
- <what nobody has tried yet>

## Still open
- <next step, specific enough to pick up cold>

## Files kept
- <path>: <what it is>
```

Take commits and results from git and from output you saw, not from memory. Never put keys, tokens, passwords or sign-in codes in a log.

`Logs/` is ignored by git because this repo is public and logs name customers and people. Confirm it with `git check-ignore Logs/Sessions/x.md`. If that prints nothing, tell the user before writing. It also means the logs exist only on this computer.

## 5. Tell the user

In a few lines: where the log is, what was kept, what was cleaned up, and anything that needs their decision. Then they can type `/exit`.
