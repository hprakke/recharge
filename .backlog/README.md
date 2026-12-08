# Working backlog

Dev working state, not documentation.

- `backlog.md` — the list. Numbers are stable IDs: use them in branch names (`fix/9-name-colour`), commits and PRs.
- `items/<#>-<slug>/` — one folder per item **once work starts**, created and kept up to date by the `work-item` skill:
  - `README.md` — the item record (copy of `items/_template.md`): questions and answers, acceptance criteria, test
    cases with results, change notes. Committed.
  - `pr.md` — the PR body, built from the record. Committed.
  - `evidence/` — gitignored, local only: `snapshots/` (`ui-snapshot --item <#>`), screenshots, game logs, test
    output (`regression-before.txt` / `regression-after.txt`). Attach what the PR needs by hand.

Status: an item is **in progress** when its folder `items/<#>-<slug>/` exists (on its branch). `backlog.md` only marks
`[ ]` open and `[x]` shipped, set in a separate commit after the PR merges. Fix branches never edit `backlog.md`:
neighbouring items sit on adjacent lines, so parallel branches would conflict.
