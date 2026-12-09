---
paths:
  - ".github/**"
  - "tools/**"
  - "installer/**"
  - "launcher/**"
---

# Paths are an API

- Workflows trigger on and build from fixed paths. Before renaming or moving anything, grep `.github/workflows/` for the old and new path and update every reference.
- A push to `dev` publishes to beta, `master` to stable. `launcher/**` changes republish the launcher binary to every user; `installer/bootstrap/**` on `master` rebuilds the permanent installer.
