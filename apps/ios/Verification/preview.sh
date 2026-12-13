#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
root="$PWD"
bundle="$root/.build/preview/MausBotPreview.app"
binary="$bundle/Contents/MacOS/MausBotPreview"
mkdir -p "$(dirname "$binary")"
export CLANG_MODULE_CACHE_PATH="$root/.build/modules"
if [[ ! -x "$binary" ]] || [[ -n "$(find MausBot Verification/Preview.swift Verification/PreviewSeed.swift Verification/preview.sh -newer "$binary" -print -quit)" ]]; then
  echo 'Compiling the shared SwiftUI preview…'
  swiftc -target "$(uname -m)-apple-macos15" -swift-version 6 -strict-concurrency=complete \
    -warnings-as-errors -parse-as-library -j 6 -DINTERACTIVE_PREVIEW MausBot/*.swift MausBot/*/*.swift \
    Verification/PreviewSeed.swift Verification/Preview.swift -o "$binary"
  info="$bundle/Contents/Info.plist"
  plutil -create xml1 "$info"
  plutil -insert CFBundleIdentifier -string app.mausbot.swiftui-preview "$info"
  plutil -insert CFBundleExecutable -string MausBotPreview "$info"
  plutil -insert CFBundleName -string MausBotPreview "$info"
  plutil -insert CFBundlePackageType -string APPL "$info"
  plutil -insert CFBundleVersion -string 1 "$info"
  plutil -insert LSMinimumSystemVersion -string 15.0 "$info"
  plutil -insert NSHighResolutionCapable -bool true "$info"
  codesign --force --sign - "$bundle"
fi
if [[ "${1:-}" == "--build-only" ]]; then exit 0; fi
echo '本地界面预览使用临时数据和样例回复。关闭窗口即清除这个工作区。'
cd ../..
exec node --experimental-strip-types apps/ios/Verification/fixture.mjs "$binary" preview
