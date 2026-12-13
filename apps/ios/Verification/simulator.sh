#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -z "${DEVELOPER_DIR:-}" && -d /Applications/Xcode.app/Contents/Developer ]]; then
  export DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer
fi
if ! xcrun --sdk iphoneos --show-sdk-path >/dev/null 2>&1 ||
   ! xcrun --sdk iphonesimulator --show-sdk-path >/dev/null 2>&1; then
  echo 'Missing iOS SDK. Install and open Xcode, finish first launch, then run Verification/simulator.sh again.' >&2
  exit 2
fi

xcodebuild -version
output="${MAUS_IOS_OUTPUT:-$PWD/.build/review}"
mkdir -p "$output"
report="$(mktemp -d "$output/Simulator.XXXXXXXX")"
echo "Build logs and test results: $report"
build=(-project MausBot.xcodeproj -scheme MausBot -derivedDataPath "$PWD/.build/DerivedData")
xcodebuild "${build[@]}" -configuration Release -destination 'generic/platform=iOS' \
  CODE_SIGNING_ALLOWED=NO build | tee "$report/release.log"

pair="$(xcrun simctl list -j | node -e '
  const { runtimes, devicetypes } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  const candidates = runtimes.filter(r => r.identifier.includes(".iOS-") && r.isAvailable && parseInt(r.version) >= 18);
  const ios = candidates.sort((a, b) => b.version.localeCompare(a.version, "en", { numeric: true }))[0];
  if (!ios) {
    console.error("Install the iOS simulator runtime from Xcode settings or use xcodebuild -downloadPlatform iOS");
    process.exit(2);
  }
  const phones = (ios.supportedDeviceTypes ?? devicetypes).filter(d => d.name.startsWith("iPhone"));
  const phone = phones.find(d => d.name === "iPhone 16") ?? phones.find(d => d.name === "iPhone 16 Pro") ?? phones[0];
  if (!phone) { console.error("This iOS runtime lists no iPhone."); process.exit(2) }
  console.log(ios.identifier + " " + phone.identifier);
')"
read -r runtime device <<< "$pair"
udid="$(xcrun simctl create "MausBot QA $$" "$device" "$runtime")"
[[ "$udid" =~ ^[0-9a-fA-F-]{36}$ ]] || exit 2
cleanupSimulator() {
  xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
  xcrun simctl delete "$udid"
}
trap cleanupSimulator EXIT
echo "Testing on $device, $runtime"
xcrun simctl bootstatus "$udid" -b
xcodebuild "${build[@]}" -configuration Debug -destination "platform=iOS Simulator,id=$udid" \
  -parallel-testing-enabled NO -resultBundlePath "$report/Tests.xcresult" test | tee "$report/tests.log"
xcrun xcresulttool export attachments --path "$report/Tests.xcresult" --output-path "$report/Attachments"
