#!/bin/bash
# Points this runner at its newest finished Xcode 27, for both iPhone workflows, so that what a pull request proves is what
# TestFlight gets. Apple takes no upload built with an older SDK than iOS 27's from April 2027 (ITMS-90725). GitHub's
# runner also holds betas and release candidates, some under a finished version's name by way of a link: only real folders
# count, and only those named with a plain number. Kept out of app/, where a change would send the Android app out too.
set -euo pipefail
xcode=$(find /Applications -maxdepth 1 -type d -name 'Xcode_*.app' | grep -E '/Xcode_27(\.[0-9]+)*\.app$' | sort -V | tail -1 || true)
[ -n "$xcode" ] || { echo "No finished Xcode 27 on this runner:"; ls -d /Applications/Xcode*; exit 1; }
sudo xcode-select -s "$xcode"
xcodebuild -version
xcrun --sdk iphoneos --show-sdk-version
