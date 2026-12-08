# Working backlog

Dev working state, not documentation.

- `backlog.md` — the list. Numbers are stable IDs: use them in branch names (`fix/9-name-colour`), commits and PRs.
- `items/<#>-<slug>/` — one folder per item **once work starts**, created and kept up to date by the `work-item` skill:
  - `README.md` — the item record (copy of `items/_template.md`): questions and answers, acceptance criteria, test
    cases with results, change notes. Committed.
  - `pr.md` — the PR body, built from the record. Committed.
  - `evidence/` — gitignored, local only: `snapshots/` (`ui-snapshot --item <#>`), screenshots, game logs, test
    output (`regression-before.txt` / `regression-after.txt`). Attach what the PR needs by hand.

Status lives in `backlog.md` (`[ ]` open, `[~]` in progress with a link to the item folder, `[x]` shipped).
