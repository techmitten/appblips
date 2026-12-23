# plist-compat

`package.json` overrides every `plist` in the dependency tree with this
folder. It is plist 5 (`>=5.2.2`, which includes the fixes for
GHSA-rwwr-mcmf-whxp from 5.0.1, the OpenStep/binary prototype pollution guard
from 5.1.1, and the binary plist resource exhaustion follow-up from 5.1.2, while
keeping `bigint: false` by default unlike plist 6) plus CommonJS and ESM default
export compatibility for tools still on plist 3 (`@capacitor/cli`, `native-run`,
`simple-plist`, `@electron/osx-sign`, `@electron/universal`, and
`app-builder-lib`).

Note: `index.cjs` loads `plist-real` via `require()`, which requires Node
22.12+ (or Node 20.19+) where `require(esm)` is enabled by default.

Remove it (and the `plist` / `plist-real` entries) once `npm ls plist` shows
nothing asking for a version below 5.2.2 (and upstream packages drop the
default import or adopt plist 5+).
