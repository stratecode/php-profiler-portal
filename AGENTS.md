# Working rules

- Code, comments, commits, docs, issues and PRs in English.
- Architectural choices get an ADR in `docs/adr/`; plan work in `docs/ROADMAP.md`.
- Small PRs, Conventional Commits, branches `feat/…`, `fix/…`, `docs/…`.
- Definition of done: `make test`, `make vector-test` and `make e2e` pass; docs and CHANGELOG updated.
- Never claim it works without running it; paste the commands and results in the PR.
- User input reaches SQL only as bound parameters. Keep ports bound to `127.0.0.1`.
