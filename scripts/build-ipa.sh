#!/usr/bin/env bash
set -euo pipefail

# Build unsigned SkiFriend.ipa locally on macOS (requires Xcode.app installed)
# and optionally upload it directly to the VPS SideStore repository.

if ! xcodebuild -version >/dev/null 2>&1; then
  echo "ERROR: Full Xcode.app is required locally. Either install Xcode from App Store or run GitHub Actions (.github/workflows/build-ios-ipa.yml)."
  exit 1
fi

npm run build
npx cap sync ios

rm -rf build/DerivedData build/ipa SkiFriend.ipa
xcodebuild clean build \
  -project ios/App/App.xcodeproj \
  -scheme App \
  -configuration Release \
  -sdk iphoneos \
  -derivedDataPath build/DerivedData \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  DEVELOPMENT_TEAM=""

mkdir -p build/ipa/Payload
cp -R build/DerivedData/Build/Products/Release-iphoneos/App.app build/ipa/Payload/
(cd build/ipa && zip -qry ../../SkiFriend.ipa Payload)

echo "Built SkiFriend.ipa:"
ls -lh SkiFriend.ipa

if [ -n "${VPS_HOST:-}" ]; then
  echo "Uploading SkiFriend.ipa to ${VPS_HOST}:/opt/ski-friend/sidestore/SkiFriend.ipa ..."
  ssh "${VPS_HOST}" "mkdir -p /opt/ski-friend/sidestore"
  scp SkiFriend.ipa "${VPS_HOST}:/opt/ski-friend/sidestore/SkiFriend.ipa"
  echo "SideStore source updated!"
fi
