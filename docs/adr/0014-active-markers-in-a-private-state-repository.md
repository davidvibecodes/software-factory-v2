# Active markers and interruption counts are kept in a private state repository

Each founder's monitor publishes a presence marker so that the other founders' monitors can see who is active, idle and under their weekly threshold. Presence and usage must not be committed to a target (ADR 0003), so they are kept in a separate private repository, the state repository.

Each marker is a ref in the state repository, one per founder and target. It points at a commit holding a small JSON record: founder, target, state (idle, claimed or merging), last heartbeat, session start, weekly usage percentage, the founder's threshold and the factory version. A heartbeat updates the ref only if it still holds the expected value, using the same rule as the merge lock (ADR 0004). A marker is stale after two monitor cycles without a heartbeat. A clean exit deletes the ref. Other sessions ignore stale markers and never delete them.

The state repository also holds the interruption counts for each issue (ADR 0011).

Markers are used only to favour a founder for the next eligible issue (see the spec's Queue priority) and for display in the status command. They never decide a claim, because the claim ref does that. Payloads hold no secrets. The repository is private, so usage figures and activity stay within the founders even if a target is public.

## Considered Options

- A marker file committed to the target. Rejected because it would put factory content in a target (ADR 0003), and on the default branch it would move `main` on every heartbeat.
- A marker in a comment on the standing factory sessions issue. Rejected because a comment edited every few minutes is noisy and public on a public target.
- A time-to-live on the marker ref. Used only as the staleness rule for suggestions, never for ownership.

## Note on the availability of the state repository

The state repository is needed for presence and interruption counts. If GitHub cannot be reached, the monitor cannot publish a marker, so presence is unknown and the favour rule is not applied. Claims and merges do not depend on the state repository, so the queue keeps moving.
