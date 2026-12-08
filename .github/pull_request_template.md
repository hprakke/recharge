## Backlog item

<!-- e.g. #9 — New hub usernames default to green instead of white (.backlog/backlog.md) -->

## Change notes

- **What changed:**
- **Why / root cause:**
- **User-visible effect:**
- **Risk / areas touched:**
- **Not done / follow-ups:**
- **Loader DLLs re-staged?** <!-- yes / not applicable (no Recharge.Loader*/ModApi/Module.* change) -->

## Test cases

<!-- Written before the fix. Levels: unit · component · integration · in-game · visual. -->

| ID | Level | Given / When | Expected | Result | Evidence |
|---|---|---|---|---|---|
| N.1 | | | | | |

### Regression proof

<!-- The new test (or scripted check) FAILS on the base commit and PASSES with the fix. Paste both outputs or screenshots. -->

### UI snapshot diff (before → after)

<!-- node tools/ui-snapshot.mjs compare before after --item <#> — paste the summary table; attach diff images for changed routes.
     Visual, navigation and behaviour changes are judged together: every change is either intended (explain) or a regression. -->

### Smoke test

<!-- docs/smoke-test.md — pass/fail per flow, screenshots for in-game flows. -->

## How to verify

```
node next/tools/build-ui.mjs && node --test tests/ui/
dotnet test tests/dotnet/Recharge.Tests
```
