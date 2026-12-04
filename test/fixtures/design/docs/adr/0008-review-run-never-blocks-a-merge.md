# A separate review run fixes what it finds and never blocks a merge

After an implement run that produced commits, a separate fresh review run reads the branch, built from Sandcastle's review prompt, and fixes what it finds. No review finding blocks a merge, and the findings are summarised on the pull request. The implement run itself still calls the `code-review` skill, and there is no second `code-review` call in the review run. Matt Pocock's `pr` skill is not used; the runner writes the pull request text.
