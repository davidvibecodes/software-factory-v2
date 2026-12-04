# The runner stops its own agent processes and does not trust Sandcastle's success result

Sandcastle does not stop the `claude` process when a run is aborted or its runner dies under the no-sandbox provider, and it can report a killed run as a success. So the runner tags each run's processes, stops every tagged process after every run, successful or not, and confirms none is left before touching the working copy or releasing anything. A run counts as finished only if Claude's final result event is in the raw output. A founder's own stop releases the work through the same route.
