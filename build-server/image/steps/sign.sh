#!/bin/sh
# Stage "signing" (no network, read-only root). Signs the unsigned outputs
# with the job's keystore, which is mounted read-only at /secrets and never
# enters any other container. Passwords are read from files, never args.
set -eu

BT="$ANDROID_HOME/build-tools/36.0.0"
ALIAS="$(cat /secrets/alias)"

fail() { echo "ERROR: $1"; exit 1; }

for t in $(echo "${OUTPUTS:-apk}" | tr ',' ' '); do
  case "$t" in
    apk)
      "$BT/zipalign" -P 16 -f 4 /work/out/app-unsigned.apk /tmp/aligned.apk || fail "Aligning the APK failed."
      "$BT/apksigner" sign --ks /secrets/keystore --ks-key-alias "$ALIAS" \
        --ks-pass file:/secrets/storepass --key-pass file:/secrets/keypass \
        --v4-signing-enabled false --out /work/signed/app.apk /tmp/aligned.apk \
        || fail "Signing the APK failed. Check the keystore, its password and the key alias."
      "$BT/apksigner" verify /work/signed/app.apk || fail "The signed APK did not verify."
      echo "APK signed"
      ;;
    aab)
      cp /work/out/app-unsigned.aab /tmp/app.aab
      jarsigner -keystore /secrets/keystore -storepass:file /secrets/storepass -keypass:file /secrets/keypass \
        -sigalg SHA256withRSA -digestalg SHA-256 /tmp/app.aab "$ALIAS" >/tmp/jarsigner.log 2>&1 \
        || { cat /tmp/jarsigner.log; fail "Signing the AAB failed. Check the keystore, its password and the key alias."; }
      cp /tmp/app.aab /work/signed/app.aab
      echo "AAB signed"
      ;;
    *) fail "Unknown output type $t." ;;
  esac
done
