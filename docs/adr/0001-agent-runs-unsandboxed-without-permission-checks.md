# The agent runs unsandboxed with permission checks skipped; the runner does GitHub writes

The agent runs directly on the founder's laptop, through Sandcastle's no-sandbox provider, with permission checks skipped and the founder's own signed-in `claude` and network open. The runner, not the agent, claims, pushes, opens pull requests, merges and labels, using the founder's own `gh` login, and hands the agent filtered issue text as a file. A mistaken or misled agent can therefore do whatever the founder's laptop account can, including reading stored credentials and sending them out, and the founders accept that risk.

The unattended run's profile is to be decided by measurement: the factory measures a run with connectors and MCP servers off, and the default is recorded here once measured. Turning them off also reduces what a misled agent can reach.

## Considered Options

- Docker or Podman with a token inside the container, which the planning session recommended and the founders declined.
- Auto mode with `git push` and `gh` blocked, which was offered and declined.

Amended 2026-12-14: the unattended run profile is decided after measurement.
