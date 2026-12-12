// Android package IDs (Play's "application ID"): suggest one from the app's
// name and check one the user typed. Play never lets an app's ID change, so
// the studio locks it after the first build; this is the single rule set both
// the build server and (from phase 2) the studio use.

// Java keywords and literals can't be a segment: Gradle and the generated R
// class would fail to compile.
const RESERVED = new Set([
  'abstract', 'assert', 'boolean', 'break', 'byte', 'case', 'catch', 'char', 'class', 'const',
  'continue', 'default', 'do', 'double', 'else', 'enum', 'extends', 'final', 'finally', 'float',
  'for', 'goto', 'if', 'implements', 'import', 'instanceof', 'int', 'interface', 'long', 'native',
  'new', 'package', 'private', 'protected', 'public', 'return', 'short', 'static', 'strictfp',
  'super', 'switch', 'synchronized', 'this', 'throw', 'throws', 'transient', 'try', 'void',
  'volatile', 'while', 'true', 'false', 'null', '_',
])

export const PACKAGE_ID_MAX_LENGTH = 150
const SEGMENT_MAX = 30

// One ID segment from free text: "Café Läbs!" -> "cafelabs", "3D Maze" -> "app3dmaze".
export function packageSegment(text, fallback = 'app') {
  let s = String(text || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  if (!s) s = fallback
  if (/^[0-9]/.test(s)) s = `app${s}`
  s = s.slice(0, SEGMENT_MAX)
  if (RESERVED.has(s)) s = `${s}app`
  return s
}

// com.<owner>.<app>, or com.<app>.app when there is no owner name yet.
export function suggestPackageId({ appName, ownerName } = {}) {
  const app = packageSegment(appName)
  if (ownerName && packageSegment(ownerName, '')) {
    return `com.${packageSegment(ownerName)}.${app}`
  }
  return `com.${app}.app`
}

// Returns null when the ID is usable, otherwise a sentence for the user.
export function packageIdError(id) {
  if (typeof id !== 'string' || !id) return 'Enter a package ID, like com.yourname.yourapp.'
  if (id.length > PACKAGE_ID_MAX_LENGTH) return `A package ID can be at most ${PACKAGE_ID_MAX_LENGTH} characters.`
  const parts = id.split('.')
  if (parts.length < 2) return 'A package ID needs at least two parts separated by dots, like com.yourname.yourapp.'
  for (const part of parts) {
    if (!part) return 'A package ID can’t have empty parts (two dots in a row, or a dot at the start or end).'
    if (!/^[A-Za-z]/.test(part)) return `Each part must start with a letter (“${part}” doesn’t).`
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(part)) return `Use only letters, digits and _ in each part (“${part}” has other characters).`
    if (RESERVED.has(part.toLowerCase())) return `“${part}” is a reserved Java word and can’t be part of a package ID.`
  }
  const lower = id.toLowerCase()
  if (lower === 'com.example' || lower.startsWith('com.example.')) return 'Google Play doesn’t accept package IDs that start with com.example.'
  if (lower === 'android' || lower.startsWith('android.') || lower.startsWith('com.android.') || lower.startsWith('com.google.')) {
    return 'That package ID belongs to Android or Google. Choose your own, like com.yourname.yourapp.'
  }
  return null
}
