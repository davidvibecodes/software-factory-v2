# A separate review run runs only for large changes and never blocks a merge

After an implement run that produced commits, a separate fresh review run reads the branch and fixes what it finds, but only when the change is large enough to need one. A change needs a review when its diff is larger than the review threshold, set in the project settings file with a default of 400 changed lines. The review run is built from Sandcastle's review prompt, adapted to any project. The implement run itself still calls the `code-review` skill, and there is no second `code-review` call in the review run. No review finding blocks a merge, and when a review runs its findings are summarised on the pull request. Matt Pocock's `pr` skill is not used; the runner writes the pull request text.

The reason for gating: the review run re-reads the whole branch in a fresh context, which costs a full run, and small changes already get a `code-review` pass inside the implement run.

Amended 2026-12-14: the review run runs only above the diff-size threshold. The rule that no finding blocks a merge is unchanged.
