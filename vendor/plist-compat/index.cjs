'use strict'
// plist 3 consumers (@capacitor/cli, native-run, simple-plist,
// @electron/osx-sign, @electron/universal, app-builder-lib) use both
// namespace and default imports, and most load it via CommonJS require().
// plist 5 is ESM-only with named exports only, so re-export them from CJS
// with .default pointing back to the namespace object. No __esModule flag:
// TypeScript's __importDefault must hand back an object with .parse and .build.
const real = require('plist-real')

const compat = {}
for (const key of Object.keys(real)) compat[key] = real[key]
compat.default = compat

module.exports = compat
