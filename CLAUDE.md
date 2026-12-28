# Distill — Signals Synthesis & Intelligence

Open-source signal intelligence system for product teams. Self-hosted web app.

## Stack
- Next.js (App Router, TypeScript)
- Vercel (hosting, cron jobs)
- Vercel Postgres / Neon (database)
- Anthropic Claude API (default LLM, swappable)
- Resend (email intake webhook + digest delivery)

## Structure
- `src/` — application source code (Next.js App Router)
- `src/lib/llm/` — provider interface and types
- `src/lib/providers/` — LLM implementations (Anthropic, OpenAI, Ollama)
- `mcp-server/` — MCP server for Claude Desktop integration
- `migrations/` — Drizzle database migrations
- `tests/` — test files
- `docs/` — documentation
- `scripts/` — utility scripts

## Rules
- Never commit .env or .dev.vars
- All config via environment variables — zero hardcoded secrets
- LLM provider must be swappable — core logic is provider-agnostic
- AGPL-3.0 license

## Active Context

**Shipped milestones:**
1. Foundation — Intake, Structuring & Synthesis + Digest
2. Dashboard Redesign
3. Signal Actions & Intelligence Feeds (login hardening, signal status, MCP server, Linear, input management, RSS feeds, signal sources UI, cross-stream tagging, dashboard upgrades)
4. Dashboard IA & Synthesis Visibility (4 phases, 11 plans, 29 commits)

**Current milestone:** None — post-launch iteration (branding, UX polish, community feedback)

## Working Here

- **`main` is production.** Merging to it deploys. It is protected: changes arrive by pull request, and the checks in `.github/workflows/checks.yml` must pass first.
- **How a change ships:** branch, commit, `/verify` (which runs `/security-gate`), pull request, checks pass, merge. "Push it" from the user covers opening the pull request and merging it once the checks pass.
- **Do not push, merge or bump the version until asked.** Finishing the work is not being asked.
- **Never go around a failing check.** Fix the cause, or ask.
- **Commit format:** `{type}({scope}): {description}`. Types: feat, fix, test, refactor, perf, docs, style, chore.
- **One commit per task.** Each separate change gets its own commit.
- **Never commit secrets.** Do not stage .env, .pem, .key, credentials, or token files.
- **This repo is public.** No customer names, call content or private addresses in code, tests, commits or pull requests.
- **Do not fabricate content.** Only use what the user explicitly states when writing about the project.
- **End of a session:** the user runs `/pk-exit` to keep files, clean up and write a log in `Logs/Sessions/` (not in git).

The three skills are trimmed from [Pipekit](https://github.com/withpiper/pipekit) and changed for this repo, so they are updated by hand. Don't run Pipekit's sync script here: it would replace them.

## Code Intelligence

Prefer LSP over Search/Grep/Glob/Read for semantic code navigation — it's faster, precise, and avoids reading entire files:
- `goToDefinition` / `goToImplementation` to jump to source
- `findReferences` to see all usages across the codebase
- `workspaceSymbol` to find where something is defined
- `documentSymbol` to list all symbols in a file
- `hover` for type info without reading the file
- `incomingCalls` / `outgoingCalls` for call hierarchy

Before renaming or changing a function signature, use `findReferences` to find all call sites first.

Use Search/Grep/Glob for non-semantic lookups: literal strings, comments, config values, filename discovery, non-code assets, or when LSP is unavailable.

After writing or editing code, check LSP diagnostics before moving on. Fix any type errors or missing imports immediately.
