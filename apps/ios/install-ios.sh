#!/bin/bash
# bash install-ios.sh [--all|--build|--install|--renew]
# Default (--all): build a Release from current working files and install onto the configured iPhone.
set -euo pipefail
umask 077
fail() { echo "停止：$*" >&2; exit 1; }
usage() {
  cat <<'EOF'
用法：bash install-ios.sh [选项]
  （无参数） / --all          监测 iPhone、编译签名并覆盖安装（默认）
  --build / --build-only      仅预编译并校验签名，不要求连接 iPhone
  --install / --install-only  仅校验并安装已有预编译产物，不重新编译
  --renew                     使用上次安装快照重新编译续签（供 renew-iphone.sh 调用）
EOF
}
root=$(cd "$(dirname "$0")" && pwd -P)
case "${1:-all}" in
  all|--all) mode=all ;;
  --build|--build-only) mode=build ;;
  --install|--install-only) mode=install ;;
  --renew) mode=renew ;;
  -h|--help) usage; exit 0 ;;
  *) fail '用法：bash install-ios.sh [--all|--build|--install|--renew]' ;;
esac
[[ $# -le 1 ]] || fail '用法：bash install-ios.sh [--all|--build|--install|--renew]'
export DEVELOPER_DIR=${DEVELOPER_DIR:-/Applications/Xcode.app/Contents/Developer}
config=${MAUSBOT_PHONE_CONFIG:-$root/../../../.mausbot-iphone.local}
[[ -r $config ]] || fail "请在 $config 写一行：TEAM_ID BUNDLE_ID DEVICE_UDID（空格分隔）"
read -r team bundle phone extra < "$config" || fail '手机配置为空或缺少结尾换行'
[[ $team =~ ^[A-Z0-9]{10}$ && $bundle =~ ^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+$ && $phone =~ ^[A-Fa-f0-9-]{20,40}$ && -z $extra ]] || fail '请检查手机配置格式'
state="$HOME/Library/Application Support/MausBot-iOS/$team-$bundle-$phone"
mkdir -p "$state"
if [[ $mode == renew ]]; then
  [[ -s $state/installed.tar && -s $state/expiry ]] || fail '没有上次安装记录，请先执行 bash install-ios.sh'
  echo '续签使用本机上次安装快照，不使用当前开发代码。'
fi
app="$state/DerivedData/Build/Products/Release-iphoneos/MausBot.app"
if [[ $mode == install ]]; then
  [[ -d $app ]] || fail '没有预编译产物，请先执行 bash install-ios.sh --build'
fi
if [[ $mode != build ]]; then
  echo "[1/4] 请连接并解锁 iPhone：$bundle"
  xcrun devicectl device info lockState --device "$phone" --timeout 20
fi
mkdir "$state/running" || fail "已有任务；若上次异常退出，请确认后执行 rmdir '$state/running'"
trap 'rmdir "$state/running"' EXIT
work=$(mktemp -d "$state/run.XXXXXXXX")
trap 'rm -rf -- "$work"; rmdir "$state/running"' EXIT

verify_app() {
  echo '[3/4] 校验签名、设备和有效期'
  codesign --verify --deep --strict "$app"
  [[ $(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$app/Info.plist") == "$bundle" ]] || fail '应用标识不匹配'
  security cms -D -i "$app/embedded.mobileprovision" > "$work/profile.plist"
  python3 -I - "$work/profile.plist" "$team" "$bundle" "$phone" "$work/expiry" <<'PY'
import datetime, pathlib, plistlib, sys, time
profile, team, bundle, phone, target = sys.argv[1:]
p = plistlib.loads(pathlib.Path(profile).read_bytes())
if phone not in p.get('ProvisionedDevices', []) or p['Entitlements']['application-identifier'] != team + '.' + bundle:
    sys.exit('描述文件与设备或应用不匹配')
expiry = p['ExpirationDate'].replace(tzinfo=datetime.timezone.utc)
print('描述文件有效期至', expiry.astimezone().isoformat())
if expiry.timestamp() <= time.time(): sys.exit('描述文件已过期，请检查 Xcode 中的 Apple 账户')
pathlib.Path(target).write_text(str(int(expiry.timestamp())) + '\n')
PY
}

if [[ $mode != install ]]; then
  mkdir "$work/src"
  if [[ $mode == renew ]]; then
    source_tar="$state/installed.tar"
  else
    tar -C "$root" --exclude=xcuserdata --exclude=.build --exclude=DerivedData --exclude=build --exclude=docs -cf "$work/source.tar" .
    source_tar="$work/source.tar"
  fi
  tar -xf "$source_tar" -C "$work/src"
  dest="platform=iOS,id=$phone"
  [[ $mode == build ]] && dest="generic/platform=iOS"
  echo "[2/4] Release 编译及自动签名。完整日志：$state/build.log"
  xcodebuild -project "$work/src/MausBot.xcodeproj" -scheme MausBot -configuration Release \
    -destination "$dest" -derivedDataPath "$state/DerivedData" -jobs 3 \
    -disableAutomaticPackageResolution -allowProvisioningUpdates \
    CODE_SIGN_STYLE=Automatic DEVELOPMENT_TEAM="$team" MAUSBOT_APP_ID="$bundle" build 2>&1 | \
    tee "$state/build.log" | awk '/Resolve Package|Fetching|SwiftCompile|SwiftDriver|CodeSign |error:|BUILD (SUCCEEDED|FAILED)/ {print substr($0,1,150); fflush()}' || fail "编译失败，查看 $state/build.log"
fi

verify_app

if [[ $mode == build ]]; then
  mv "$work/source.tar" "$state/prebuilt.tar"
  mv "$work/expiry" "$state/prebuilt.expiry"
  echo "完成：MausBot 已预编译并签名（$app）。连接 iPhone 后执行 bash install-ios.sh --install 即可安装。"
  exit 0
fi

if [[ $mode == renew ]]; then
  old=$(cat "$state/expiry")
  new=$(cat "$work/expiry")
  [[ $old =~ ^[0-9]+$ ]] || fail '旧有效期记录损坏'
  (( new > old )) || fail 'Xcode 未延长有效期，未覆盖手机。请临近到期时重试，或检查 Xcode 的 Apple 账户。'
fi

echo '[4/4] 覆盖安装并启动，不卸载旧 App'
xcrun devicectl device install app --device "$phone" --timeout 120 "$app"
if [[ $mode == all ]]; then
  mv "$work/source.tar" "$state/installed.tar"
  rm -f "$state/prebuilt.tar" "$state/prebuilt.expiry"
elif [[ $mode == install && -s $state/prebuilt.tar ]]; then
  mv "$state/prebuilt.tar" "$state/installed.tar"
  rm -f "$state/prebuilt.expiry"
fi
mv "$work/expiry" "$state/expiry"
xcrun devicectl device process launch --terminate-existing --device "$phone" --timeout 30 "$bundle" || fail '已安装，但未确认启动；请解锁后手动打开 MausBot'
echo '完成：MausBot 已安装并启动。'
