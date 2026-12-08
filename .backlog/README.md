# Working backlog

Dev working state, not documentation.

- `backlog.md` — the list. Numbers are stable IDs: use them in branch names (`fix/9-name-colour`), commits and PRs.
- `items/<#>-<slug>.md` — one file per item **once work starts** (copy `items/_template.md`). It holds the questions
  and answers, acceptance criteria, test cases with results, and change notes; the PR body is built from it.
  Created and kept up to date by the `work-item` skill.

Status lives in `backlog.md` (`[ ]` open, `[~]` in progress with a link to the item file, `[x]` shipped).
