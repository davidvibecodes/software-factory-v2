# Software factory

This repo holds the implementation of the software factory: the Sandcastle runner, the vendored Matt Pocock skills and the factory CLI. The design it implements is recorded in the design repo, `davidvibecodes/software-factory-design-v2`, at the `design-lock` tag.

## Agent skills

### Issue tracker

Issues live as GitHub issues in `davidvibecodes/software-factory-v2`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage.md`.

### Domain docs

Single-context layout: `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

## Where the design is authoritative

- The design repo is the authority for `GLOSSARY.md` and `docs/adr/`. Make a change there first.
- This repo holds copies of both. Copy a change across in the same session. `npm test` fails while the copies differ from the snapshot in `test/fixtures/design/`, and CI fails while the copies or the snapshot differ from the design repo's `main`. Refresh the snapshot with `npm run check:drift -- <design-checkout> --update`.
- Refer to tickets by their name with a link, not by bare number.
