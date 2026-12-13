# AppBlips Android build server

Turns an AppBlips project into a signed Android **APK** (to install and test) and **AAB** (for Google Play). It runs on the owner's own machine, a home server for now. Only the `web.appblips.com` Worker calls it (from phase 2), through a Cloudflare Tunnel. Browsers never reach it directly.

```
Worker ──HTTPS──► Cloudflare (Access) ──tunnel──► cloudflared ──► api :8787
                                                                   │  queue: one build at a time
                                                                   ▼
                                     docker run (fresh container per stage, builder image)
                                       key check  keytool: keystore + password   no network
                                       web        unzip, npm build, CDN bundling  allow-list proxy only
                                       android    icons, Capacitor, Gradle        no network
                                       signing    zipalign, apksigner, jarsigner  no network
                                                                   │
                                     upload queue (overlaps the next build) ──► R2 (once)
```

## Layout

| Path | What |
|---|---|
| `server.js` | HTTP server: body size cap, then `lib/api.js` |
| `lib/api.js` | The routes (Fetch `Request` in, `Response` out) and the bearer-secret check |
| `lib/jobs.js` | Job records (`jobs/<id>.json`), the build queue, the upload queue, restart recovery, pruning |
| `lib/runner.js` | Runs the stages as Docker containers with limits, a timeout and a disk watchdog; cleans logs |
| `lib/keystore.js` | `POST /v1/keystores`: a new PKCS12 upload keystore with a random password |
| `lib/r2.js`, `lib/storage.js` | R2 over its S3 API (SigV4 on `node:crypto`), multipart upload with resume |
| `lib/meta.js`, `lib/packageId.js` | Job and signing validation; package ID rules (the studio will reuse these) |
| `lib/zip.js` | Minimal zip writer for the CLI |
| `image/` | The builder image: `Dockerfile`, `prepare-template.js` (Capacitor template + warm Gradle cache), `steps/` (what runs in each container), ImageMagick policy |
| `proxy/squid.conf` | The egress allow-list for the web stage |
| `docker-compose.yml`, `Dockerfile.api` | api + egress-proxy + cloudflared |
| `setup.sh` | One script from a fresh Ubuntu Server to a running service |
| `scripts/submit.js` | Command-line client (does what the Worker will do) |

No npm dependencies: Node built-ins only.

## Setup (Ubuntu Server 24.04 or 26.04)

```sh
git clone https://github.com/techmitten/appblips && cd appblips/build-server
sudo ./setup.sh
```

The script:
- installs Docker;
- creates a 40 GB volume for job folders (`WORK_SIZE`) and `/run/appblips-build` for keystores waiting to be used (a tmpfs, so they're gone on reboot);
- writes `.env` with a new `BUILD_API_SECRET`, asks for the tunnel token and the R2 keys, and builds the images (about 10 minutes the first time);
- sets up the firewall: deny incoming, SSH only from the home network, and no traffic from job containers to the host;
- checks sshd (keys only) and adds the home network to fail2ban's `ignoreip` if fail2ban is installed;
- starts everything.

Then, once, in Cloudflare:

1. **Tunnel** (Zero Trust → Networks → Tunnels): route `build.appblips.com` to `http://api:8787`. Nothing is forwarded on the router; `cloudflared` connects outward.
2. **Access** (Zero Trust → Access → Applications): protect `build.appblips.com` with a *Service Auth* policy and a service token. The Worker sends `CF-Access-Client-Id` / `CF-Access-Client-Secret`, so everything else is refused at Cloudflare's edge before it reaches the house.
3. **R2**: create the bucket and its expiry rule (finished builds are kept for 7 days):
   ```sh
   npx wrangler r2 bucket create appblips-android-builds
   npx wrangler r2 bucket lifecycle add appblips-android-builds expire-builds builds/ --expire-days 7 --abort-multipart-days 1
   ```
   Make an R2 API token with **Object Read & Write on this bucket only** for `.env`. Keystore backups go to a different bucket that only the Worker can write (phase 2); this server never gets access to it.

**Moving to a VPS later**: clone, `sudo ./setup.sh`, copy `.env`, point the tunnel at the new machine. Nothing else depends on the home server.

## API

Every request needs `Authorization: Bearer $BUILD_API_SECRET` (and, through the tunnel, the Access service-token headers). Bodies are capped at 60 MB.

### `POST /v1/keystores` → 201
Body (optional): `{ "commonName": "My App" }`. Returns `{ keystore (base64 PKCS12), storeType, storePassword, keyAlias: "upload", keyPassword, sha1, sha256 }`. This call is **synchronous and separate from builds**, so the Worker saves the keystore (encrypted in D1, backed up to R2) *before* any build uses it. The server keeps no copy.

### `POST /v1/jobs` → 202
`multipart/form-data`:

| Field | |
|---|---|
| `meta` | JSON: `kind` (`html` or `codebase`), `appName` (≤ 50), `packageId`, `versionCode` (1…2100000000, must grow with every Play upload), `versionName`, `outputs` (`["apk"]` default, `["apk","aab"]`, `["aab"]`), `bundleCdn` (default `true`), `iconBackground` (`#RRGGBB`, default: the icon's corner colour) |
| `project` | zip: the HTML/CSS/JS files (with `index.html`), or a Codebase project's source (`package.json` with a `build` script; output in `dist/`, `build/` or `out/`) |
| `icon` | PNG, JPEG or WebP, at least 512 × 512 |
| `keystore` | the keystore file |
| `signing` | JSON: `keyAlias`, `storePassword`, `keyPassword` |

Returns the job (see below). `400` with `fields: { name: message }` for bad input; `503` when 20 jobs are already waiting.

### `GET /v1/jobs/:id` → 200
```json
{ "jobId": "…", "status": "queued|web|android|signing|uploading|done|failed|cancelled",
  "position": 0, "upload": { "sentBytes": 0, "totalBytes": 0 },
  "artifacts": [{ "type": "apk", "r2Key": "builds/<id>/my-app-1.0.apk", "size": 3500000, "sha256": "…", "uploaded": true }],
  "warnings": ["Needs internet: https://… (download failed: HTTP 404)"],
  "error": null, "logTail": ["…last 200 log lines, without paths or passwords…"] }
```
`error` is a sentence meant for the user. `warnings` lists CDN URLs that couldn't be bundled (the app still needs internet for those).

### `DELETE /v1/jobs/:id`
Cancels a queued or running job (the running container is killed). `409` once the build is finished.

### `GET /v1/health`
Queue length, the current job, free disk and the builder image version.

## How a job runs

1. **Key check**: `keytool -list` with the given password and alias, so a wrong password fails in seconds rather than after a Gradle build.
2. **web** (`steps/web.js`). The only stage that runs user code (npm scripts), and the most locked down: read-only root, tmpfs home, 4 CPUs, 6 GB, 10 minutes, uid 1000, no capabilities. Its only network is an internal Docker network whose one exit is Squid, which allows the npm registry and the CDN hosts. Squid refuses private and link-local addresses, and the host firewall drops anything aimed at the host.
   - It unzips the project and drops symlinks.
   - For Codebase projects it runs `npm ci`/`npm install` and `npm run build`.
   - CDN bundling (`steps/bundle-cdn.js`) downloads libraries from jsDelivr, unpkg, cdnjs, esm.sh, the Tailwind CDN and Google Fonts into `cdn-vendor/` and rewrites the URLs. It follows esm.sh/ES-module imports, CSS `url()`/`@import`, and import-map folder entries such as `three/addons/`.
   - URLs it can't bundle stay online and are reported as warnings.
3. **android** (`steps/android.js`, no network). Copies the warmed Capacitor 8 template, puts the site in `www/`, writes the name and package ID, and makes the launcher icons from the upload: legacy, round and adaptive (the icon fills the area the mask shows, on the background colour), plus a splash screen. Then it runs Gradle `--offline` for an unsigned `assembleRelease` and/or `bundleRelease`.
4. **signing** (`steps/sign.sh`, no network, read-only). zipalign + apksigner (v2/v3) for the APK, jarsigner for the AAB. The keystore enters only the key-check and signing containers, as read-only files. Passwords are never in arguments or environment variables. The keystore is deleted the moment signing ends.
5. **upload**: each file goes to R2 once, in 5 MiB parts. Progress is reported after each part (roughly 15 s per part at 2.85 Mbit/s), and an interrupted upload resumes. The next build starts while this one uploads.

Limits (in `.env`): `MAX_QUEUE`, `BUILD_CPUS`, `BUILD_MEMORY`, `JOB_DISK_LIMIT_MB` (a watchdog kills a job whose folder grows past it), `WEB_TIMEOUT_MIN`, `ANDROID_TIMEOUT_MIN`.

**After a restart**, a job cut off mid-build is retried once if its keystore is still in `/run`. Otherwise it fails with "please start it again", and the Worker can resubmit. Uploads resume. Job records are pruned after 7 days, like the files in R2.

## Operations

```sh
docker compose ps                     # api, egress-proxy, cloudflared
docker compose logs -f api            # jobs, failures, uploads
docker compose exec egress-proxy tail -f /var/log/squid/access.log   # what the sandbox tried to reach
sudo ./setup.sh                       # update: rebuilds images, restarts
```

To update Android or Capacitor: change `CAPACITOR_VERSION` / the SDK packages in `image/Dockerfile` (keep them in step with the AppBlips app's `android/`), then run `setup.sh` again.

## Testing

Unit tests run with the rest of AppBlips (`npm test` in the repo root, `testing/testAndroidBuild*.js`).

End to end, against a running server (fixtures in `testing/fixtures/android-build/`):

```sh
export BUILD_API_URL=https://build.appblips.com BUILD_API_SECRET=… CF_ACCESS_CLIENT_ID=… CF_ACCESS_CLIENT_SECRET=…
export R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=…   # to download the results
F=../testing/fixtures/android-build
node scripts/submit.js $F/app --name "Tip Splitter" --icon $F/icon.png --aab --keystore tip.json --out out/
node scripts/submit.js $F/website --name "Harbour Café" --icon $F/icon.png --keystore cafe.json --out out/
node scripts/submit.js ../store/apps/pinball-hero --name "Pinball Hero" --icon ../store/apps/pinball-hero/icon-512.png --keystore pinball.json --out out/
node scripts/submit.js $F/codebase --name "Counter" --icon $F/icon.png --aab --keystore counter.json --out out/
VERBOSE=1 node scripts/submit.js $F/probe --name "Probe" --icon $F/icon.png --keystore probe.json   # every PROBE line: blocked / none
```

The first run with a new `--keystore` file creates the keystore and saves it there. Later runs reuse it (add `--version-code 2` for an update).

To run it on a workstation without R2 or a tunnel: `STORAGE=local` in `.env`, then `docker compose up -d egress-proxy` and `node server.js` with `DATA_DIR`/`SECRETS_DIR` pointing at writable folders. Finished files stay on disk (testing only; production never serves files from home).
