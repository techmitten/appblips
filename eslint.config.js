import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import react from 'eslint-plugin-react'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  // testing/fixtures/android-build holds sample user projects for the build server.
  // store/apps are published App Store apps (and store/dist* their builds):
  // users' own code, which may share globals across script files, not AppBlips source.
  globalIgnores(['dist', 'dist-desktop', 'dist-electron', 'dist-server', 'android', 'pinokio', '.wrangler', 'testing/fixtures/android-build', 'store/apps', 'store/dist', 'store/dist-preview']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: { react },
    languageOptions: {
      ecmaVersion: 2020,
      // __AICODEZERO_VERSION__ is substituted by Vite's `define` (vite.config.js).
      globals: { ...globals.browser, __AICODEZERO_VERSION__: 'readonly' },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      // Lets ESLint see that <Component /> in JSX counts as using Component,
      // so unused imports/variables are caught without blanket exemptions.
      'react/jsx-uses-vars': 'error',
      'no-unused-vars': 'error',
    },
  },
  {
    files: ['vite.config.js', 'server.js', 'electron/**/*.js', 'testing/**/*.js', 'scripts/**/*.js', 'build-server/**/*.js'],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
  {
    // Sandboxed Electron preload: CommonJS with both browser and Node globals.
    files: ['electron/**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { ...globals.browser, ...globals.node },
    },
  },
])
