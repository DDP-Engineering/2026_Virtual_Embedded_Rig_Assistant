# Test outputs

Evidence that functional tests leave behind: screenshots, receipts, original logs and platform
probes. Each test writes to a folder named after its spec file, never after a ticket:
`<spec-name>/` or `<spec-name>/<native|browser|platform>/`, for example `display-masking/native/`
from `tests/e2e/display-masking.spec.ts`. Evidence collected by hand uses `YYYY-MM-DD_<topic>/`.
Local test helpers, such as the Python environment for plugin tests (`plugin-test-python/`), also
live here.

Everything here except this README is ignored by Git. Evidence that must be kept is added
deliberately with `git add -f`. Measurements and scores of the [evaluators](../evaluators/README.md)
do not belong here; they go to [`../evaluation-outputs/`](../evaluation-outputs/README.md).
