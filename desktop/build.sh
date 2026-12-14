#!/bin/bash
set -eu
app="$PWD/dist/GSA.app"
dest="$app/Contents"
mkdir -p "$dest/MacOS" "$dest/Resources"
cp dist/{server.mjs,app.js,demo.worker.js,style.css,index.html,THIRD-PARTY.txt} "$dest/Resources/"
cp LICENSE "$dest/Resources/"
command -v node > "$dest/Resources/node-path"
cat > "$dest/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>com.ryfinance.gsa</string>
<key>CFBundleName</key><string>GSA</string>
<key>CFBundleExecutable</key><string>GSA</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>0.7.0</string>
<key>CFBundleIconFile</key><string>GSA</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict></plist>
PLIST
swift desktop/icon.swift
iconutil -c icns dist/GSA.iconset -o "$dest/Resources/GSA.icns"
swiftc -O desktop/main.swift -o "$dest/MacOS/GSA"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
echo "Built $app"
