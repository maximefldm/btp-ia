#!/usr/bin/env bash
# Rejoue mobile/tests sur un émulateur Android (« android ») ou sur un simulateur Apple (nom de l'appareil).
# Images et journaux dans essais/<appareil>.
set -uo pipefail
who=$1
out="$PWD/essais/$(echo "$who" | tr -cd 'A-Za-z0-9')"
mkdir -p "$out"
if [ "$who" = android ]; then
  # Le passage en français relance le système après le démarrage : on attend qu'il réponde trois fois de suite.
  ok=0
  for _ in $(seq 60); do
    if [ "$(adb shell getprop persist.sys.locale)" = fr-FR ] && adb shell pm path android >/dev/null 2>&1; then ok=$((ok + 1)); else ok=0; fi
    [ $ok -ge 3 ] && break
    sleep 5
  done
  [ $ok -ge 3 ] || { echo "::error::Android ne répond pas"; exit 1; }
  adb reverse tcp:3000 tcp:3000
  adb install -r android/app/build/outputs/apk/debug/app-debug.apk || exit 1
  dev=()
else
  id=$(xcrun simctl list devices available | grep -E "$who" | tail -1 | grep -oE '[0-9A-F-]{36}')
  [ -n "$id" ] || { xcrun simctl list devices available; exit 1; }
  xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b
  xcrun simctl spawn "$id" defaults write -g AppleLanguages -array fr-FR
  xcrun simctl spawn "$id" defaults write -g AppleLocale -string fr_FR
  xcrun simctl shutdown "$id"; xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b
  xcrun simctl status_bar "$id" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  xcrun simctl install "$id" build/ios/Build/Products/Debug-iphonesimulator/App.app || exit 1
  dev=(--device "$id")
fi
failed=0
# Vingt-cinq minutes au plus (macOS n'a pas « timeout »).
perl -e 'alarm 1500; exec @ARGV' maestro ${dev[@]+"${dev[@]}"} test -e PASSWORD="$DEMO_PASSWORD" --test-output-dir "$out" --debug-output "$out/journal" --format junit --output "$out/resultat.xml" mobile/tests || failed=1
# En cas d'échec, ce que le téléphone annonce de l'écran (TalkBack lit la même chose).
[ "$who" = android ] && [ $failed = 1 ] && { adb shell uiautomator dump /sdcard/ecran.xml && adb shell cat /sdcard/ecran.xml | grep -oE '(text|content-desc|class)="[^"]+"' | head -80; }
[ "$who" = android ] && adb logcat -d -t 2000 > "$out/logcat.txt"
# Lecteur de PDF d'Apple : ses erreurs ne se voient que dans le journal du simulateur.
[ "$who" = android ] || xcrun simctl spawn "$id" log show --last 25m --style compact --predicate '(process CONTAINS[c] "quicklook" OR process CONTAINS[c] "preview" OR (process == "App" AND subsystem CONTAINS[c] "quicklook")) AND messageType >= 16' 2>/dev/null | cut -c1-300 | tail -60
[ "$who" = android ] || xcrun simctl shutdown "$id"
echo "::group::images"; node scripts/mobile/images.mjs "$out"; echo "::endgroup::"
exit $failed
