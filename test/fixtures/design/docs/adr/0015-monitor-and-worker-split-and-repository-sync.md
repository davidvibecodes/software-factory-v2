# The monitor and the workers are separate, and the factory's code is kept current by the monitor

Each laptop runs one monitor, a plain script inside WSL that has no model calls. It is started from Windows at log-on, and it runs a worker for each issue it takes. The monitor polls the queue on a ten-minute cycle with conditional requests, checks the default branch with `git ls-remote`, publishes the presence marker (ADR 0014), checks approvals for issues awaiting review, and keeps the local copies of the factory's repositories current. A worker is a child process that claims one issue and runs Claude for it.

The progress repository (the factory's code) and the skills repository (the vendored skills, ADR 0009) are separate. The monitor keeps a local copy of each under `~/.software-factory/`. The progress repository is followed on a `stable` tag, which is moved only after the factory's own test suite passes, so a bad push cannot reach all three laptops at once. The skills repository is synced to the version the progress repository names. A copy is never changed while a worker is running, and updates apply between runs or while the monitor is idle. If a sync fails, the laptop keeps its last good copy, and preflight warns once the copy is older than three cycles.

Preflight does not check GitHub on each run. It checks the local copies and when they last synced.

Why: checking GitHub from every run costs API calls and session time, and a monitor that holds the copies current needs no model use at all. The old exit rule of the watch mode becomes an idle state, so a monitor can keep running all day.

## Considered Options

- Watching for new commits on the default branch. Rejected because issues are not commits, and a new issue with no commit would not be seen.
- Running Claude to read the queue on each cycle. Rejected because the queue check is deterministic and costs no model use when it is done in code.
- A desktop application. Rejected in favour of a script run from Windows through WSL, since all three founders run WSL and the script runs there with the same tools.
- Checking the skills and progress repositories from each run. Replaced by the monitor's local sync.
