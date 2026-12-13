# Android build fixtures

Projects for testing the build server end to end (`build-server/README.md`,
"Testing"). The Game fixture is `store/apps/pinball-hero`.

- `app/`: an App-studio style single file: Tailwind CDN, Google Fonts, React from esm.sh through an import map.
- `website/`: a multi-page Website-studio style project with Leaflet from unpkg.
- `codebase/`: a small React + Vite project (Codebase studio).
- `probe/`: a Codebase project whose install and build scripts try to reach the home network, the internet and secrets. Every line it prints that starts with `PROBE` should say `blocked` / `none`.
