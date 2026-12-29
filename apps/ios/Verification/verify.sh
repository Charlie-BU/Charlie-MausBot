#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
root="$PWD"
fixture=1
ui=0
presentations=0
motion=0
speech=0
ios=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-fixture) fixture=0 ;;
    --ui) ui=1 ;;
    --presentations) ui=1; presentations=1 ;;
    --motion) motion=1 ;;
    --speech) speech=1 ;;
    --ios) ios=1 ;;
    *) echo 'Usage: Verification/verify.sh [--no-fixture] [--ui] [--presentations] [--motion] [--speech] [--ios]' >&2; exit 2 ;;
  esac
  shift
done

scratch="$(mktemp -d "${TMPDIR:-/tmp}/maus-swift.XXXXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
ulimit -c 0
export CLANG_MODULE_CACHE_PATH="$scratch/modules"
export SWIFTPM_MODULECACHE_OVERRIDE="$scratch/modules"
output="${MAUS_IOS_OUTPUT:-$root/.build/review}"
mkdir -p "$output"
output="$(cd "$output" && pwd)"
if [[ -z "${DEVELOPER_DIR:-}" && -d /Applications/Xcode.app/Contents/Developer ]]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
swiftc --version
node --version
flags=(-target "$(uname -m)-apple-macos15" -swift-version 6 -strict-concurrency=complete
  -warnings-as-errors -parse-as-library -j "${MAUS_IOS_JOBS:-3}")
sources=(MausBot/*.swift MausBot/*/*.swift)
core=(MausBot/Core/*.swift)
design=(MausBot/Design/*.swift)

echo 'Checking the Web design source, plists and Xcode targets'
node Verification/web-design.mjs
plutil -lint MausBot/Info.plist MausBot.xcodeproj/project.pbxproj
mkdir "$scratch/project"
cp -R project.yml Config MausBot Tests UITests Verification "$scratch/project/"
(cd "$scratch/project" && xcodegen generate)
for file in MausBot/Info.plist MausBot.xcodeproj/project.pbxproj MausBot.xcodeproj/project.xcworkspace/contents.xcworkspacedata MausBot.xcodeproj/xcshareddata/xcschemes/MausBot.xcscheme; do
  diff -u "$file" "$scratch/project/$file"
done

cd "$scratch/project"
echo 'Parsing iOS-only branches (syntax only)'
frontend="$(xcrun --find swift-frontend)"
env -u SDKROOT "$frontend" -parse -target arm64-apple-ios18.0 -D DEBUG "${sources[@]}" Tests/*.swift UITests/*.swift
env -u SDKROOT "$frontend" -parse -target arm64-apple-ios18.0 "${sources[@]}"
echo 'Typechecking the UIKit paths supported by Mac Catalyst'
sdk="$(xcrun --sdk macosx --show-sdk-path)"
catalyst=(-target "$(uname -m)-apple-ios18.0-macabi" -sdk "$sdk"
  -Fsystem "$sdk/System/iOSSupport/System/Library/Frameworks" -I "$sdk/System/iOSSupport/usr/include"
  -strict-concurrency=complete -warnings-as-errors -parse-as-library -j "${MAUS_IOS_JOBS:-3}")
swiftc "${catalyst[@]}" -swift-version 6 -DDEBUG -typecheck "${sources[@]}"
echo 'Checking the Release path with Swift 6'
swiftc "${catalyst[@]}" -swift-version 6 -typecheck "${sources[@]}"
echo 'Typechecking the shared Debug code and compiling an optimized macOS library'
swiftc "${flags[@]}" -DDEBUG -typecheck "${sources[@]}"
swiftc "${flags[@]}" -O -emit-library -module-name MausBot "${sources[@]}" -o "$scratch/libMausBot.dylib"

echo 'Running Swift contracts and the companion interoperability vectors'
swiftc "${flags[@]}" -DSTANDALONE "${core[@]}" "${design[@]}" Tests/Contracts.swift -o "$scratch/unit"
"$scratch/unit" "$root/../../server/testing/fixtures/phone-jobs.json" | tee "$output/unit.log"
swiftc "${flags[@]}" MausBot/Core/PhoneKeys.swift MausBot/Core/PhoneMux.swift Verification/Transport.swift -o "$scratch/transport"
"$scratch/transport" "$root/../../companion/src/e2e/vectors/v1.json" | tee "$output/transport.log"

echo 'Testing long transcripts in an optimized Swift build'
swiftc "${flags[@]}" -O "${core[@]}" Verification/Load.swift -o "$scratch/load"
"$scratch/load" | tee "$output/load.log"
swiftc "${flags[@]}" "${core[@]}" Verification/BrowserSmoke.swift -o "$scratch/browser-smoke"

if (( fixture )); then
  echo 'Testing isolated server, desktop companion and relay'
  swiftc "${flags[@]}" "${core[@]}" Verification/PreviewSeed.swift Verification/Smoke.swift -o "$scratch/smoke"
  export MAUS_IOS_SAMPLE_OUTPUT="$scratch/sample.json"
  (cd "$root/../.." && node --experimental-strip-types apps/ios/Verification/fixture.mjs "$scratch/smoke") | tee "$output/fixture.log"
fi
if (( ui )); then
  echo 'Rendering SwiftUI layouts in a UIKit window with Mac Catalyst'
  bundle="$scratch/MausUIKitQA.app"
  mkdir -p "$bundle/Contents/MacOS"
  runner="$bundle/Contents/MacOS/MausUIKitQA"
  swiftc "${catalyst[@]}" -swift-version 6 -DVERIFICATION "${sources[@]}" Verification/PreviewSeed.swift \
    Verification/Walkthrough.swift Verification/Effects.swift Verification/Accessibility.swift Verification/Render.swift -o "$runner"
  bash Verification/marks.sh "$bundle/Contents/Resources"
  info="$bundle/Contents/Info.plist"
  plutil -create xml1 "$info"
  plutil -insert CFBundleIdentifier -string app.mausbot.qa-catalyst "$info"
  plutil -insert CFBundleExecutable -string MausUIKitQA "$info"
  plutil -insert CFBundleName -string MausUIKitQA "$info"
  plutil -insert CFBundlePackageType -string APPL "$info"
  plutil -insert CFBundleVersion -string 1 "$info"
  plutil -insert LSUIElement -bool true "$info"
  plutil -insert UIApplicationSceneManifest -json '{"UIApplicationSupportsMultipleScenes":false,"UISceneConfigurations":{"UIWindowSceneSessionRoleApplication":[{"UISceneDelegateClassName":"MausVerificationScene"}]}}' "$info"
  codesign --sign - --force "$bundle"
  echo 'Checking navigation, marked text, message actions and editing using the UIKit controls'
  "$runner" "$scratch" --accessibility | tee "$output/accessibility.log"
  if (( presentations )); then
    echo 'Checking live presentations in a temporary visible UIKit window'
    "$runner" "$scratch" --presentations | tee "$output/presentations.log"
  fi
  "$runner" "$output/UIKit"
  if (( fixture )); then
    "$runner" "$output/Sample" "$scratch/sample.json"
  fi
  if (( motion )); then
    echo 'Comparing live and static Markdown in the same UIKit window'
    "$runner" "$output/Reveal" --reveal | tee "$output/reveal.log"
    for take in flow effects stream; do
      size=780x1528
      expected=480
      flag="--$take"
      if [[ "$take" == flow ]]; then flag="--walkthrough"; fi
      if [[ "$take" == stream ]]; then size=780x688; expected=192; fi
      arguments=("$flag")
      if [[ "$take" == effects ]]; then arguments+=(--ui-history); fi
      video="$output/MausBot-$take.mp4"
      echo "Recording the scripted UIKit walkthrough ($take)"
      "$runner" "$output" "${arguments[@]}" | ffmpeg -y -loglevel error -nostdin -f rawvideo -pixel_format rgba \
        -video_size "$size" -framerate 30 -i pipe:0 -c:v libx264 -crf 17 -preset veryfast -pix_fmt yuv420p \
        -threads 3 -movflags +faststart "$video"
      frames="$(ffprobe -loglevel error -select_streams v:0 -show_entries stream=nb_frames -of csv=p=0 "$video")"
      [[ "$frames" = "$expected" ]] || { echo "Incomplete $take walkthrough: $frames frames" >&2; exit 1; }
      awk -F, -v count="$expected" 'NR>1 {if ($1!=NR-2 || $2<=last) bad=1; last=$2}
        END { print count " frames captured in " last " ms"; exit (bad || NR!=count+1) }' "$output/${flag#--}.csv"
    done
  fi
fi
if (( speech )); then
  echo 'Synthesizing two local examples into memory without playback'
  swiftc "${flags[@]}" "${core[@]}" "${design[@]}" MausBot/Features/SpeechReader.swift Verification/ReadAloud.swift -o "$scratch/speech"
  "$scratch/speech" | tee "$output/speech.log"
fi
if (( motion )); then
  echo 'Rendering the shared SwiftUI animation'
  swiftc "${flags[@]}" "${core[@]}" "${design[@]}" Verification/Motion.swift -o "$scratch/motion"
  "$scratch/motion" | ffmpeg -y -loglevel error -nostdin -f rawvideo -pixel_format rgba -video_size 720x900 \
    -framerate 60 -i pipe:0 -c:v libx264 -crf 16 -pix_fmt yuv420p -movflags +faststart -threads 4 "$output/MausBot-motion.mp4"
  ffprobe -loglevel error -show_entries stream=nb_frames,avg_frame_rate,duration,width,height -of compact "$output/MausBot-motion.mp4"
fi
if (( ios )); then
  MAUS_IOS_OUTPUT="$output" "$root/Verification/simulator.sh"
else
  echo 'iOS build and simulator tests were not requested. Pass --ios on a Mac with Xcode.'
fi
echo "Verification output: $output"
