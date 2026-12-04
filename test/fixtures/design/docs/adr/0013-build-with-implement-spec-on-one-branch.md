# The build uses implement-spec on one integration branch, ending in one pull request

The factory is built with Matt Pocock's implement-spec skill, which runs the whole ticket graph on one integration branch and ends in one pull request for the founder to review. Its cost is that it is heavy on one Pro window, and it has no step for recovering a run cut off by a usage limit. That risk is accepted, and the window is checked before the build starts.

## Considered Options

- The implement skill, one ticket per session, which the planning session recommended. The founders chose implement-spec.
