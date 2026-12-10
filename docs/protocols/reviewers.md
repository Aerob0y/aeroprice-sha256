# Reviewer agents

Four Claude Code subagents look for ways to improve the product, one per protocol, and raise GitHub issues for Michael to tick off. They read and run the app but never edit code or commit.

| Agent | Protocol | Looks for |
| --- | --- | --- |
| `review-form` | [Form](form.md) | Charts and views to add, layout, labels and units, exports (PNG, CSV), ease of use |
| `review-functionality` | [Functionality](functionality.md) | Missing or half-built features against `STATUS.md` and the docs, SHALLs without real tests, edge cases |
| `review-accuracy` | [Accuracy](accuracy.md) | Calculation rules in `docs/modules/*/spec.md` and `src/calc/`, untested edge cases and identities |
| `review-security` | [Security](security.md) | CSP, save-file encryption, data never leaving the browser, dependencies, no client data |

Definitions: `.claude/agents/review-<protocol>.md`. Edit those files to change what a reviewer looks for.

## Running one

In Claude Code, in this repo, say for example "use the review-form agent" (or "run all four reviewer agents"). Each reviewer:

1. Reads `docs/overview.md` and its protocol, then the code or the running app (screenshots with Playwright for Form).
2. Lists open issues and skips anything already raised.
3. Raises at most 8 issues, one job each, with What / Where / Done when / How to check.

Run one reviewer at a time to keep cost down; once per release or step is enough.

## How issues flow

1. New issues carry `ai:inbox` plus `review:<protocol>`.
2. Michael sorts them: `ai:current` (do soon), `ai:backlog` (some day), or closes them.
3. Agents work `ai:current` issues as in [AI-WORKFLOW.md](../../AI-WORKFLOW.md): `ai:doing`, then a PR and `ai:review`.
4. Michael closes the issue after review.
