---
name: Trello Use
description: Use when working with Trello boards/cards for this project (read backlog, create/update/move cards, track status). Includes setup guidance for Trello MCP in OpenCode.
---

# Trello (OpenCode) — Project Workflow

Use this skill when the user asks to manage work in Trello (boards, lists, cards, backlog, status, checklists, comments).

## Rules

- Never expose API keys, tokens, OAuth secrets, or full credential values in chat, logs, or files.
- Do not invent board/list/card IDs. Discover them first.
- Prefer read/inspect actions before mutating cards.
- When updating cards, be factual: what was done, tests/checks executed, blockers/pending items.
- Confirm before destructive/bulk actions (archive/delete many cards, mass moves).

## Setup (if Trello is not connected)

If Trello tools are not available in the current session:

1. Check MCP status with the shell tool: `opencode mcp list`
2. If a Trello MCP server is configured but not authenticated, tell the user to run `/mcps`, select the Trello server, and sign in.
3. If no Trello MCP server is configured, ask the user which Trello MCP server/URL they want to use (do not guess). Then add it with:
   - `opencode mcp add trello --global --url <trello-mcp-url>` (or project-local if requested)
4. After connection/auth, reload if needed and re-check available tools.

Do not run interactive auth flows through the shell tool.

## How to use Trello in OpenCode

- If Trello MCP tools are available, use them directly (normal tool calls) or via Code Mode when appropriate.
- In Code Mode, discover Trello tools first with `search({ query: "trello" })` and use the exact returned tool path/signature.
- Common workflow:
  1. Identify the target board (by name) and relevant lists (e.g., Backlog, Doing, Review, Done / Homolog / Prod as used by the team).
  2. Read card details before editing.
  3. Create/update card with clear title, description, acceptance criteria, and labels/checklist when useful.
  4. Move card to the correct list when status changes.
  5. Add a short progress comment with evidence (commands/results) when relevant.

## Card update template (recommended)

When posting progress/comments, include:
- **Status:** what changed
- **Files/areas:** main files or components touched
- **Validation:** commands/tests run and result
- **Pending:** blockers or next step

## PetRoute mapping (suggested)

- `Backlog`: planned work
- `Doing`: in progress
- `Review/QA`: awaiting validation
- `Homolog`: deployed/ready for homologation
- `Done`: validated and completed

Adapt to the actual board lists used by the team (do not rename lists automatically).
