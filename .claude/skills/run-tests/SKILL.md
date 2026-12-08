---
name: run-tests
description: Run the repo's automated tests (app/tests/*.test.mjs, launcher tests). Use after changing app/src (incl. the Amplifier editor in app/src/maps) or launcher/.
---

# Run tests

Setup: `docs/local-setup.md`.

- **JS (`app/src/**`)**: each `app/tests/*.test.mjs` is a standalone Node script, no install needed. Run the relevant ones: `node app/tests/<name>.test.mjs`. All of them: `for t in app/tests/*.test.mjs; do node "$t" || echo "FAIL $t"; done`.
- **Launcher**: `cargo test --manifest-path launcher/Cargo.toml`; integration: `bash launcher/tests/integration.sh`.
- **`next/` (.NET app)**: no test projects exist. Verify by building (`build-app` skill) and running it.

Report failures with their output; don't summarise them away.
