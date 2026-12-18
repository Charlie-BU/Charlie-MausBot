#!/bin/bash
set -euo pipefail

destination="${1:?Missing preview resources directory}"
mkdir -p "$destination"
for file in MausBot/Resources/Images.xcassets/Mark*.imageset/mark*.svg MausBot/Resources/Images.xcassets/App*.imageset/mark*.svg; do
  [[ -e "$file" ]] || continue
  mark="$(basename "$(dirname "$file")" .imageset)"
  if [[ "$file" == */mark-dark.svg ]]; then mark="$mark-dark"; fi
  sips -s format png -Z 128 "$file" --out "$destination/$mark.png" >/dev/null
done
