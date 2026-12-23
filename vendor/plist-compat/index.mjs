// See index.cjs. ESM consumers (@electron/universal) use `import * as plist`,
// while @electron/osx-sign uses `import plist from 'plist'`. plist 5 only
// provides named exports.
import * as real from 'plist-real'

export * from 'plist-real'
export default real
