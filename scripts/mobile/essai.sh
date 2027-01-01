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
  # Présentation du clavier glissé, qui couvre le clavier au premier mot de passe.
  xcrun simctl spawn "$id" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true
  xcrun simctl shutdown "$id"; xcrun simctl boot "$id"; xcrun simctl bootstatus "$id" -b
  xcrun simctl status_bar "$id" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3
  # Juste après son premier démarrage, le simulateur occupe tout le Mac plusieurs minutes : pilote en retard, appuis perdus. Six minutes d'attente au plus.
  charge() { sysctl -n vm.loadavg | awk '{print int($2)}'; }
  echo "Charge du Mac : $(charge), $(sysctl -n hw.ncpu) cœurs"
  for _ in $(seq 36); do [ "$(charge)" -lt $(($(sysctl -n hw.ncpu) * 2)) ] && break; sleep 10; done
  echo "Charge au départ des essais : $(charge)"
  ps -Ao pcpu,comm -r | head -12 | cut -c1-150
  xcrun simctl install "$id" build/ios/Build/Products/Debug-iphonesimulator/App.app || exit 1
  dev=(--device "$id")
  perl -e 'alarm 480; exec @ARGV' maestro --device "$id" test --test-output-dir "$out/chauffe" scripts/mobile/chauffe.yaml || echo "::warning::Premier lancement trop lent, essais lancés quand même"
  echo "Charge après le premier lancement : $(charge)"
fi
failed=0
seen=$(cat acces.log 2>/dev/null | wc -l)
# Quarante minutes au plus (macOS n'a pas « timeout »).
perl -e 'alarm 2400; exec @ARGV' maestro ${dev[@]+"${dev[@]}"} test -e PASSWORD="$DEMO_PASSWORD" --test-output-dir "$out" --debug-output "$out/journal" --format junit --output "$out/resultat.xml" mobile/tests || failed=1
# Inscription, avant l'essai d'appel qui laisse le téléphone verrouillé.
# Appel d'un collègue, application fermée : le compte de démonstration est d'abord reconnecté.
if [ "$who" = android ]; then
  maestro test --test-output-dir "$out/inscription" mobile/tests/inscription.yaml || failed=1
  maestro test -e PASSWORD="$DEMO_PASSWORD" --test-output-dir "$out/appel" mobile/tests/connexion.yaml && node scripts/mobile/essai-appel.mjs "$out/appel" || failed=1
fi
# En cas d'échec, ce que le téléphone annonce de l'écran (TalkBack lit la même chose).
[ "$who" = android ] && [ $failed = 1 ] && { adb shell uiautomator dump /sdcard/ecran.xml && adb shell cat /sdcard/ecran.xml | grep -oE '(text|content-desc|class)="[^"]+"' | head -80; }
# Écran que Maestro voyait au moment de l'échec : le premier parcours raté est rejoué, puis l'écran où il s'arrête est relu.
if [ "$who" = android ] && [ $failed = 1 ]; then
  bad=$(python3 -c 'import sys,xml.etree.ElementTree as E; print(next((c.get("name") for c in E.parse(sys.argv[1]).iter("testcase") if c.find("failure") is not None), ""))' "$out/resultat.xml")
  if [ -n "$bad" ] && ! perl -e 'alarm 240; exec @ARGV' maestro test -e PASSWORD="$DEMO_PASSWORD" "mobile/tests/$bad.yaml"; then
    perl -e 'alarm 90; exec @ARGV' maestro hierarchy > "$out/ecran.txt" 2>&1
    python3 - "$out/ecran.txt" <<'PY'
import json, sys
raw = open(sys.argv[1]).read()
def show(n, d=0):
    a = n.get("attributes") or {}
    t = a.get("text") or a.get("accessibilityText") or ""
    print("  " * min(d, 12) + f"{a.get('class', '').split('.')[-1]} {t[:70]} {a.get('bounds', '')}")
    for c in n.get("children") or []: show(c, d + 1)
try: show(json.loads(raw[raw.index("{"):]))
except Exception as e: print(e, raw[:3000])
PY
    adb shell uiautomator dump /sdcard/ecran2.xml >/dev/null && adb shell cat /sdcard/ecran2.xml | grep -oE '(text|content-desc|class|bounds)="[^"]+"' | paste -sd' ' | cut -c1-6000
  fi
fi
[ "$who" = android ] && adb logcat -d -t 2000 > "$out/logcat.txt"
# Page qui plante : iOS la recharge en silence, seuls le journal et les rapports le disent.
if [ "$who" != android ]; then
  xcrun simctl spawn "$id" log show --last 25m --style compact --predicate 'process == "App" AND (eventMessage CONTAINS[c] "didTerminate" OR eventMessage CONTAINS[c] "crash" OR eventMessage CONTAINS[c] "unresponsive" OR eventMessage CONTAINS "didStartProvisional")' 2>/dev/null | cut -c1-260 | tail -40
  for f in $(find "$HOME/Library/Logs/DiagnosticReports" -name "*.ips" -newer build/ios -print | head -4); do
    echo "Rapport $f"
    python3 -c 'import json,sys; t=open(sys.argv[1]).read().split("\n",1); d=json.loads(t[1]); print(d.get("procName"), d.get("captureTime"), d.get("exception"), d.get("termination"), d.get("asi")); [print("  ", x.get("symbol")) for x in d["threads"][d.get("faultingThread",0)]["frames"][:30]]' "$f" || head -c 1500 "$f"
  done
fi
[ $failed = 1 ] && { echo "== demandes reçues par le serveur"; tail -n +$((seen + 1)) acces.log | head -60; }
# Connexion jamais passée sur l'appareil Apple : l'appui se perd-il, ou la page ?
if [ "$who" != android ] && [ $failed = 1 ] && grep -q 'Se connecter\|Marc' "$out/resultat.xml"; then
  echo "== diagnostic $(date -u +%T)" >> acces.log
  perl -e 'alarm 300; exec @ARGV' maestro --device "$id" test --test-output-dir "$out/diagnostic" scripts/mobile/diagnostic.yaml
fi
[ "$who" = android ] || xcrun simctl shutdown "$id"
# Erreurs du serveur d'essai : une page « couldn't load » ne dit que leur numéro.
[ $failed = 1 ] && [ -f serveur.log ] && { echo "::group::serveur"; grep -v "^ *$" serveur.log | tail -120 | cut -c1-400; tail -n +$((seen + 1)) acces.log | tail -90; echo "::endgroup::"; }
echo "::group::images"; node scripts/mobile/images.mjs "$out"; echo "::endgroup::"
exit $failed
