# Contributing

Issues and pull requests are welcome.

- Run `npm test` before opening a PR; it requires Node.js ≥ 22 and Python 3 (stdlib only).
- Keep all scripts zero-dependency (Node standard library and Python standard library only).
- Every new rule needs a unit test that fails on the violation and passes on clean code.
- If you change CLI flags or rule defaults, update `SKILL.md`, `README.md`, and `CHANGELOG.md` in the same PR.
