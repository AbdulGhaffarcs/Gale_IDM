#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
release=1
output="$PWD/dist/$name-$version-$release-x86_64.pkg.tar.zst"
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT

install -d "$stage/opt/Gale" "$stage/usr/bin" "$stage/usr/share/applications"
cp -a dist/linux-unpacked/. "$stage/opt/Gale/"
touch "$stage/opt/Gale/resources/arch-package"
ln -s "/opt/Gale/$name" "$stage/usr/bin/$name"
install -Dm644 assets/icon-256.png "$stage/usr/share/icons/hicolor/256x256/apps/$name.png"
install -Dm644 LICENSE "$stage/usr/share/licenses/$name/LICENSE"
cat > "$stage/usr/share/applications/$name.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Gale
Comment=Manage file and video downloads
Exec=/opt/Gale/$name
Icon=$name
Terminal=false
Categories=Network;FileTransfer;
StartupWMClass=Gale
EOF

cd "$stage"
cat > .PKGINFO <<EOF
pkgname = $name
pkgbase = $name
pkgver = $version-$release
pkgdesc = A segmented download manager for Linux
url = https://github.com/AbdulGhaffarcs/Gale_IDM
builddate = $(date +%s)
packager = Gale
size = $(du -sb opt usr | awk '{sum+=$1} END {print sum}')
arch = x86_64
license = MIT
depend = gtk3
depend = libnotify
depend = nss
depend = libxss
depend = libxtst
depend = xdg-utils
depend = alsa-lib
depend = libdrm
depend = mesa
depend = libxkbcommon
depend = libsecret
depend = libx11
depend = libxcomposite
depend = libxdamage
depend = libxfixes
depend = libxrandr
depend = libxcb
depend = libcups
depend = at-spi2-core
optdepend = yt-dlp: Video downloads
optdepend = ffmpeg: Merge audio and video
optdepend = deno: YouTube JavaScript runtime
EOF

# Normalize ownership and permissions for both the file manifest and package.
chmod -R go-w opt usr
chmod 4755 opt/Gale/chrome-sandbox
bsdtar --uid 0 --gid 0 --uname root --gname root -czf .MTREE --format=mtree \
  --options='!all,use-set,type,uid,gid,mode,time,size,sha256,link' .PKGINFO opt usr
bsdtar --uid 0 --gid 0 --uname root --gname root --zstd -cf "$output" .PKGINFO .MTREE opt usr
echo "Created $output"
