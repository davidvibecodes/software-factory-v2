# The factory runs in WSL2 only, on each founder's everyday setup

All three laptops run Windows, so the factory runs inside WSL2 in each founder's everyday WSL setup, with tools installed by hand. Native Windows is not supported: Sandcastle's Windows handling was read but not run, and parts of it assume Unix tools. Whatever that WSL setup can reach, including the founder's Linux files, sign-ins and any Windows drives WSL exposes, is within the agent's reach.

The monitor (see ADR 0015) is started at log-on by a Windows Task Scheduler task that runs the factory's command inside WSL with `wsl.exe`. This keeps the factory's processes in WSL and out of Claude Desktop's background-command handling.

Amended 2026-12-14: the monitor is started from Windows through WSL, as described above.
