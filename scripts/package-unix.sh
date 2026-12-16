#!/usr/bin/env bash
# Run from the repository root, after compiling the embedded UI and release binaries.
set -euo pipefail
version=$1
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
[[ "$(node scripts/release-version.mjs)" == "$version" ]]
bin=ultra-game-dev-studio
icon=src-tauri/icons/icon.png
out="$PWD/dist/publish"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$out"
[[ -z "$(ls -A "$out")" ]] || { echo "Use an empty staging directory."; exit 1; }

case "$(uname -s)" in
  Linux)
    [[ "$(uname -m)" == x86_64 ]]
    root="$stage/deb"
    install -Dm755 "src-tauri/target/release/$bin" "$root/usr/bin/$bin"
    install -Dm644 LICENSE "$root/usr/share/doc/$bin/copyright"
    install -Dm644 "$icon" "$root/usr/share/icons/hicolor/256x256/apps/$bin.png"
    mkdir -p "$root/DEBIAN" "$root/usr/share/applications"
    cat > "$root/usr/share/applications/$bin.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Ultra Studio
Comment=Direct a crew of game development agents
Exec=/usr/bin/$bin
Icon=$bin
Terminal=false
Categories=Development;IDE;
EOF
    desktop-file-validate "$root/usr/share/applications/$bin.desktop"
    # Offer URL handling to the desktop without changing the user's defaults.
    # Keep the regular launcher and isolated smoke-test profiles independent.
    cat > "$root/usr/share/applications/$bin-invite.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Ultra Studio team invitation
NoDisplay=true
Exec=/usr/bin/$bin --studio-team-invite %u
Icon=$bin
Terminal=false
MimeType=x-scheme-handler/ultrastudio;
EOF
    desktop-file-validate "$root/usr/share/applications/$bin-invite.desktop"
    cat > "$root/DEBIAN/control" <<EOF
Package: $bin
Version: $version
Section: devel
Priority: optional
Architecture: amd64
Maintainer: Ultra Studio <AgentBurgundy@users.noreply.github.com>
Depends: libwebkit2gtk-4.1-0, libgtk-3-0, libc6 (>= 2.35), curl, xdg-utils
Recommends: git
Homepage: https://github.com/AgentBurgundy/ultra-game-dev-studio
Description: AI game development workspace with a Director and specialist agents
EOF
    deb=Ultra-Studio-Linux-x64.deb
    tarball=Ultra-Studio-Linux-x64.tar.gz
    dpkg-deb --root-owner-group --build "$root" "$out/$deb"
    [[ "$(dpkg-deb -f "$out/$deb" Version)" == "$version" ]]
    dpkg-deb -x "$out/$deb" "$stage/extracted"
    cmp LICENSE "$stage/extracted/usr/share/doc/$bin/copyright"
    executable="$stage/extracted/usr/bin/$bin"
    mkdir "$stage/Ultra-Studio"
    cp "$executable" README.md LICENSE "$stage/Ultra-Studio/"
    tar -C "$stage" -czf "$out/$tarball" Ultra-Studio
    mkdir "$stage/portable"
    tar -C "$stage/portable" -xzf "$out/$tarball"
    cmp "$stage/portable/Ultra-Studio/$bin" "$executable"
    cmp LICENSE "$stage/portable/Ultra-Studio/LICENSE"
    (cd "$out" && sha256sum "$deb" "$tarball" > linux.sha256)
    xvfb-run -a dbus-run-session -- node scripts/smoke-unix.mjs "$executable"
    ;;
  Darwin)
    app="$stage/image/Ultra Studio.app"
    contents="$app/Contents"
    mkdir -p "$contents/MacOS" "$contents/Resources" "$stage/Studio.iconset"
    cp LICENSE "$contents/Resources/LICENSE"
    for size in 16 32 128 256 512; do
      sips -z "$size" "$size" "$icon" --out "$stage/Studio.iconset/icon_${size}x${size}.png" >/dev/null
      sips -z "$((size*2))" "$((size*2))" "$icon" --out "$stage/Studio.iconset/icon_${size}x${size}@2x.png" >/dev/null
    done
    iconutil -c icns "$stage/Studio.iconset" -o "$contents/Resources/Studio.icns"
    executable="$contents/MacOS/$bin"
    lipo -create "src-tauri/target/release/$bin" "src-tauri/target/x86_64-apple-darwin/release/$bin" -output "$executable"
    lipo "$executable" -archs
    lipo "$executable" -verify_arch x86_64 arm64
    cat > "$contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>$bin</string>
<key>CFBundleIdentifier</key><string>com.agentburgundy.ugds</string>
<key>CFBundleName</key><string>Ultra Studio</string>
<key>CFBundleDisplayName</key><string>Ultra Studio</string>
<key>CFBundleIconFile</key><string>Studio.icns</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>$version</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>13.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleURLTypes</key><array><dict>
<key>CFBundleURLName</key><string>com.agentburgundy.ugds.team</string>
<key>CFBundleTypeRole</key><string>Viewer</string>
<key>CFBundleURLSchemes</key><array><string>ultrastudio</string></array>
</dict></array>
</dict></plist>
EOF
    plutil -lint "$contents/Info.plist"
    # Ad-hoc signature for Apple silicon. No claim of Apple Developer ID or notarization.
    codesign --force --sign - --timestamp=none "$app"
    codesign --verify --strict --all-architectures --verbose "$app"
    node scripts/smoke-unix.mjs "$executable"
    ln -s /Applications "$stage/image/Applications"
    dmg=Ultra-Studio-macOS-universal.dmg
    hdiutil create -volname "Ultra Studio" -srcfolder "$stage/image" -format UDZO -fs HFS+ "$out/$dmg"
    hdiutil verify "$out/$dmg"
    (cd "$out" && shasum -a 256 "$dmg" > macos.sha256)
    ;;
  *) echo "Unsupported host"; exit 1 ;;
esac
