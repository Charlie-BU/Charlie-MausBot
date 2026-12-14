#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
name=MausBotPreview
id=app.mausbot.swiftui-preview
target=(-target "$(uname -m)-apple-macos15")
build_only=0
for option in "$@"; do
  case "$option" in
    --build-only) build_only=1 ;;
    --uikit)
      name=MausBotUIKitPreview
      id=app.mausbot.uikit-preview
      sdk="$(xcrun --sdk macosx --show-sdk-path)"
      target=(-target "$(uname -m)-apple-ios18.0-macabi" -sdk "$sdk"
        -Fsystem "$sdk/System/iOSSupport/System/Library/Frameworks" -I "$sdk/System/iOSSupport/usr/include"
        -DVERIFICATION)
      ;;
    *) echo "Usage: $0 [--uikit] [--build-only]" >&2; exit 2 ;;
  esac
done
bundle="$PWD/.build/preview/$name.app"
binary="$bundle/Contents/MacOS/$name"
info="$bundle/Contents/Info.plist"
mkdir -p "$(dirname "$binary")"
export CLANG_MODULE_CACHE_PATH="$PWD/.build/modules"
if [[ ! -x "$binary" || ! -f "$info" ]] ||
   [[ -n "$(find MausBot Verification/Preview.swift Verification/PreviewSeed.swift Verification/preview.sh Verification/marks.sh -newer "$binary" -print -quit)" ]] ||
   ! codesign --verify "$bundle" 2>/dev/null; then
  echo "Compiling ${name}…"
  swiftc "${target[@]}" -swift-version 6 -strict-concurrency=complete \
    -warnings-as-errors -parse-as-library -j 6 -DINTERACTIVE_PREVIEW MausBot/*.swift MausBot/*/*.swift \
    Verification/PreviewSeed.swift Verification/Preview.swift -o "$binary"
  plutil -create xml1 "$info"
  plutil -insert CFBundleIdentifier -string "$id" "$info"
  plutil -insert CFBundleExecutable -string "$name" "$info"
  plutil -insert CFBundleName -string "$name" "$info"
  plutil -insert CFBundlePackageType -string APPL "$info"
  plutil -insert CFBundleVersion -string 1 "$info"
  plutil -insert LSMinimumSystemVersion -string 15.0 "$info"
  plutil -insert NSHighResolutionCapable -bool true "$info"
  if [[ "$name" == MausBotUIKitPreview ]]; then
    plutil -insert UIApplicationSceneManifest -json '{"UIApplicationSupportsMultipleScenes":false,"UISceneConfigurations":{"UIWindowSceneSessionRoleApplication":[{"UISceneDelegateClassName":"MausPreviewScene"}]}}' "$info"
    images=MausBot/Resources/Images.xcassets
    resources="$bundle/Contents/Resources"
    bash Verification/marks.sh "$resources"
    icons="$PWD/.build/preview/MausBot.iconset"
    mkdir -p "$icons"
    for n in 16 32 128 256 512; do
      for scale in 1 2; do
        suffix=""
        if [[ "$scale" == 2 ]]; then suffix=@2x; fi
        sips -Z "$((n * scale))" "$images/AppIcon.appiconset/AppIcon.png" \
          --out "$icons/icon_${n}x${n}${suffix}.png" >/dev/null
      done
    done
    iconutil -c icns "$icons" -o "$resources/MausBot.icns"
    plutil -insert CFBundleIconFile -string MausBot.icns "$info"
  fi
  codesign --force --sign - "$bundle"
fi
if (( build_only )); then exit 0; fi
echo '本地界面预览使用临时数据和样例回复。退出预览即清除这个工作区。'
cd ../..
exec node --experimental-strip-types apps/ios/Verification/fixture.mjs "$binary" preview
