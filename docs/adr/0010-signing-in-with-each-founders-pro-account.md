# Each founder runs on their own Claude Pro sign-in, not a setup token or API key

Each founder runs the unmodified `claude` command on their own laptop, signed in with their own Pro account, and the runner stops a session if an API key is set in the environment. The factory does not use a setup token, and no founder's credentials are shared or collected. Whether continuous queue draining counts as ordinary usage under Anthropic's terms is not defined on the published pages; the founders accept that risk, or can ask Anthropic.

## Considered Options

- A one-year setup token passed to the runs. Works for scripts on Pro, but the factory keeps the sign-in so that each founder's own login is the only credential used.
