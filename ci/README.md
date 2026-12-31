# Local checks and candidate packaging

Use Node 24 and pnpm 10.34.7. Install the locked dependencies with lifecycle scripts disabled, then run the offline checks.

```sh
pnpm install --frozen-lockfile --ignore-scripts --registry=https://registry.npmjs.org
node ci/run-checks.mjs ci/commands.json
```

The checks cover syntax, models, the native VM and the WebView. Comparisons with companion plugins require the full workspace and are excluded here. The checks do not fetch addon updates, change versions, publish, upload, deploy or install plugins.

## Optional candidate build

Run `python3 ci/build-candidate.py` separately to build a local candidate. The wrapper regenerates the overview demo preview for testing, builds in a temporary copy and checks the archive against the build output. It verifies ZIP integrity, addon identity, version, all packaged web files and JavaScript syntax. It saves the candidate under `artifacts/` without running dependency lifecycle scripts or publishing or installing the plugin.

Mac, iPad and iPhone testing is still required after a pull request merges.
