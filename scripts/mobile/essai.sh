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
  # Écran des meilleurs téléphones Android, pour des images de fiche plus fines.
  adb shell wm size 1440x3200; adb shell wm density 560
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
# Ce que Maestro voyait au moment de l'échec : textes et étiquettes de l'écran.
[ $failed = 1 ] && python3 - "$out" <<'PY'
import json, pathlib, sys
def texts(n):
    a = n.get("attributes") or {}
    t = a.get("text") or a.get("accessibilityText") or a.get("hintText")
    if t: yield f"{t[:80]} {a.get('bounds', '')}"
    for c in n.get("children") or []: yield from texts(c)
for p in pathlib.Path(sys.argv[1]).rglob("commands*.json"):
    for c in json.loads(p.read_text()):
        m = c.get("metadata") or {}
        if m.get("status") == "FAILED" and (m.get("error") or {}).get("hierarchyRoot"):
            print("Écran vu par Maestro,", p.name, json.dumps(c.get("command"), ensure_ascii=False)[:300]); print("\n".join(list(texts(m["error"]["hierarchyRoot"]))[:60]))
PY
[ "$who" = android ] && adb logcat -d -t 2000 > "$out/logcat.txt"
# Page qui plante : iOS la recharge en silence, seuls le journal et les rapports le disent.
if [ "$who" != android ]; then
  xcrun simctl spawn "$id" log show --last 25m --style compact --predicate 'process == "App" AND (eventMessage CONTAINS[c] "didTerminate" OR eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS[c] "unresponsive" OR eventMessage CONTAINS "didStartProvisional")' 2>/dev/null | cut -c1-260 | tail -40
  for f in $(find "$HOME/Library/Logs/DiagnosticReports" -name "*.ips" -newer build/ios -print | head -4); do
    echo "Rapport $f"
    python3 -c 'import json,sys; t=open(sys.argv[1]).read().split("\n",1); d=json.loads(t[1]); print(d.get("procName"), d.get("captureTime"), d.get("exception"), d.get("termination"), d.get("asi")); [print("  ", x.get("symbol")) for x in d["threads"][d.get("faultingThread",0)]["frames"][:30]]' "$f" || head -c 1500 "$f"
  done
fi
[ "$who" = android ] || xcrun simctl shutdown "$id"
echo "::group::images"; node scripts/mobile/images.mjs "$out"; echo "::endgroup::"
exit $failed
