#!/bin/bash
# Rebuild the last successfully installed snapshot only if a local record exists.
set -euo pipefail
root=$(cd "$(dirname "$0")" && pwd -P)
exec /bin/bash "$root/install-ios.sh" --renew
