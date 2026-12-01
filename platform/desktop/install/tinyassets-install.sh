#!/bin/sh
# TinyAssets' protected install, release @VERSION@: the fresh-download installer
# (`docs/decisions/untangle-2026-11/device-root-install.md` §13), built by
# `install/sign-release.mjs` into each signed release. Run it as root, as the user it is for:
#
#   sudo sh tinyassets-install [--uid <uid>] [--no-unit]
#
# It trusts itself, as downloaded over TLS from the release page, and what it carries: the
# SHA-256 of Node's tarball for each system and of the release's installer, which carries the
# release key. (The page's notes list its SHA-256 too: that catches a download corrupted on its
# way, not a release someone changed, who could change the notes as well.) It fetches both
# into a folder only root can write, checks each, unpacks Node, and runs the installer, which
# installs only what the release's signed manifest names, checked by the key it carries.
#
# Every command runs on a clean environment (`c`): of the caller's variables, only who asked
# and the network's way out pass, so nothing a `sudo -E` carries (TAR_OPTIONS, XZ_DEFAULTS,
# NODE_OPTIONS, curl's or npm's settings) reaches a command root runs. The shell itself reads
# no file or function from the caller's environment, as it is not interactive.
set -eu
base='@BASE@'
system_path=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

c() {
  /usr/bin/env -i PATH="$system_path" HOME=/root LANG=C.UTF-8 \
    ${SUDO_UID+"SUDO_UID=$SUDO_UID"} \
    ${HTTPS_PROXY+"HTTPS_PROXY=$HTTPS_PROXY"} ${HTTP_PROXY+"HTTP_PROXY=$HTTP_PROXY"} \
    ${NO_PROXY+"NO_PROXY=$NO_PROXY"} ${https_proxy+"https_proxy=$https_proxy"} \
    ${http_proxy+"http_proxy=$http_proxy"} ${no_proxy+"no_proxy=$no_proxy"} \
    ${NODE_EXTRA_CA_CERTS+"NODE_EXTRA_CA_CERTS=$NODE_EXTRA_CA_CERTS"} \
    ${SSL_CERT_FILE+"SSL_CERT_FILE=$SSL_CERT_FILE"} ${SSL_CERT_DIR+"SSL_CERT_DIR=$SSL_CERT_DIR"} \
    "$@"
}

if [ "$(c id -u)" != 0 ]; then
  echo "the protected install is root's to write: run it with sudo" >&2
  exit 1
fi
case "$(c uname -m)" in
  x86_64) url='@NODE_URL_X64@'; sum='@NODE_SHA256_X64@' ;;
  aarch64 | arm64) url='@NODE_URL_ARM64@'; sum='@NODE_SHA256_ARM64@' ;;
  *) echo "release @VERSION@ has no Node for $(c uname -m)" >&2; exit 1 ;;
esac

# The helper's state, root's, the only place it fetches into: never TMPDIR, which `sudo -E`
# leaves the user's. A folder of its own there, which the build account may pass through to
# the unpacked Node but neither list nor write.
state=/var/lib/tinyassets
c mkdir -p "$state"
if [ "$(c stat -c %u "$state")" != 0 ] || [ -n "$(c find "$state" -maxdepth 0 -perm /022)" ]; then
  echo "$state is not root's alone: nothing is fetched there" >&2
  exit 1
fi
work=$(c mktemp -d "$state/fetch.XXXXXX")
trap 'c rm -rf "$work"' EXIT
c chmod 0711 "$work"

fetched() {
  if [ -x /usr/bin/curl ]; then
    c curl -fsSL --retry 3 -o "$2" "$1"
  elif [ -x /usr/bin/wget ]; then
    c wget -q -O "$2" "$1"
  else
    echo "neither curl nor wget is installed, so nothing can be fetched" >&2
    exit 1
  fi
}
checked() {
  if [ "$(c sha256sum "$1" | c cut -d ' ' -f 1)" != "$2" ]; then
    echo "$3 is not the file release @VERSION@ names (its SHA-256 differs)" >&2
    exit 1
  fi
}

fetched "$url" "$work/node.tar.xz"
checked "$work/node.tar.xz" "$sum" "Node's tarball"
fetched "$base/installer.mjs" "$work/installer.mjs"
checked "$work/installer.mjs" '@INSTALLER_SHA256@' "installer.mjs"
c mkdir "$work/node"
c tar -xJf "$work/node.tar.xz" -C "$work/node" --strip-components=1 --no-same-owner
c "$work/node/bin/node" "$work/installer.mjs" --release "$base" --version '@VERSION@' \
  --node "$work/node" --node-tarball "$work/node.tar.xz" "$@"
