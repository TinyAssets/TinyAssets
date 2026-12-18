#!/bin/sh
# TinyAssets' protected install, release @VERSION@: the fresh-download installer
# (`docs/decisions/untangle-2026-11/device-root-install.md` §13), filled in by
# `install/build-release.mjs` for each release. `install/check-release.mjs` lists it in
# SHA256SUMS, and the release workflow's attestation names it too, so
# `gh attestation verify tinyassets-install -R TinyAssets/TinyAssets` checks a download, but
# nothing here can check itself: the manifest the installer verifies names the installer it
# runs, not this.
# Run it as root, as the user it is for, on Linux or macOS:
#
#   sudo sh tinyassets-install [--uid <uid>] [--no-unit]
#
# It trusts itself, as downloaded over TLS from the release page, and what it carries: the
# size and SHA-256 of Node's tarball for each system and of the release's installer, which
# carries the Sigstore trusted root and the release workflow's identity. (The page's notes list
# its SHA-256 too: that catches a download corrupted on its way, not a release someone changed,
# who could change the notes as well.) It fetches both into a folder only root can write, over
# HTTPS alone (redirects too), each fetch bounded by its size and a time, checks each one's size
# and then its SHA-256, unpacks Node, and runs the installer, which installs only what the
# release's attested manifest names, verified as the release workflow's own. It needs curl:
# wget can bound neither a file's size nor every redirect's scheme.
#
# Every command runs on a clean environment (`c`): of the caller's variables, only who asked
# and the network's way out pass, so nothing a `sudo -E` carries (TAR_OPTIONS, XZ_DEFAULTS,
# NODE_OPTIONS, curl's settings) reaches a command root runs. The shell itself reads no file
# or function from the caller's environment, as it is not interactive. Its PATH is the
# system's own folders, never `/usr/local`, which Homebrew gives a Mac's user to write. Its
# umask is its own too: sudo keeps a caller's stricter one (077 would make the unpacked Node,
# and so the install's runtime, the user's runner could not run).
set -eu
umask 022
base='@BASE@'
system_path=/usr/sbin:/usr/bin:/sbin:/bin
unset lang

# `c` runs on the system's own locale (`$lang`) once the system is known; before, on none,
# never on a caller's `lang`, which `sudo -E` would pass.
c() {
  /usr/bin/env -i PATH="$system_path" HOME=/root ${lang+"LANG=$lang"} \
    ${SUDO_UID+"SUDO_UID=$SUDO_UID"} \
    ${HTTPS_PROXY+"HTTPS_PROXY=$HTTPS_PROXY"} ${HTTP_PROXY+"HTTP_PROXY=$HTTP_PROXY"} \
    ${NO_PROXY+"NO_PROXY=$NO_PROXY"} ${https_proxy+"https_proxy=$https_proxy"} \
    ${http_proxy+"http_proxy=$http_proxy"} ${no_proxy+"no_proxy=$no_proxy"} \
    ${NODE_EXTRA_CA_CERTS+"NODE_EXTRA_CA_CERTS=$NODE_EXTRA_CA_CERTS"} \
    ${SSL_CERT_FILE+"SSL_CERT_FILE=$SSL_CERT_FILE"} ${SSL_CERT_DIR+"SSL_CERT_DIR=$SSL_CERT_DIR"} \
    "$@"
}

# The helper's state, root's, the only place it fetches into (never TMPDIR, which `sudo -E`
# leaves the user's), the system's own SHA-256 tool and its locale (`system.ts`), by system;
# Node's tarball by system and machine, as nodejs.org names them.
case "$(c uname -s)" in
  Linux) state='@STATE_LINUX@'; digest=sha256sum; lang='@LOCALE_LINUX@' ;;
  Darwin) state='@STATE_MACOS@'; digest='shasum -a 256'; lang='@LOCALE_MACOS@' ;;
  *) echo "release @VERSION@ installs on Linux and macOS, not $(c uname -s)" >&2; exit 1 ;;
esac
if [ "$(c id -u)" != 0 ]; then
  echo "the protected install is root's to write: run it with sudo" >&2
  exit 1
fi
case "$(c uname -s)-$(c uname -m)" in
  Linux-x86_64) url='@NODE_URL_LINUX_X64@'; size='@NODE_SIZE_LINUX_X64@'
    sum='@NODE_SHA256_LINUX_X64@' ;;
  Linux-aarch64 | Linux-arm64) url='@NODE_URL_LINUX_ARM64@'; size='@NODE_SIZE_LINUX_ARM64@'
    sum='@NODE_SHA256_LINUX_ARM64@' ;;
  Darwin-x86_64) url='@NODE_URL_DARWIN_X64@'; size='@NODE_SIZE_DARWIN_X64@'
    sum='@NODE_SHA256_DARWIN_X64@' ;;
  Darwin-arm64) url='@NODE_URL_DARWIN_ARM64@'; size='@NODE_SIZE_DARWIN_ARM64@'
    sum='@NODE_SHA256_DARWIN_ARM64@' ;;
  *) echo "release @VERSION@ has no Node for $(c uname -m)" >&2; exit 1 ;;
esac

# A folder of its own in the state, root's alone. The state's owner and mode are read by
# POSIX's own `ls -n` and `find -perm`, which Linux's and macOS's tools both speak.
c mkdir -p "$state"
if [ "$(c ls -ldn "$state" | c awk '{ print $3 }')" != 0 ] \
   || [ -n "$(c find "$state" -prune \( -perm -020 -o -perm -002 \) -print)" ]; then
  echo "$state is not root's alone: nothing is fetched there" >&2
  exit 1
fi
work=$(c mktemp -d "$state/fetch.XXXXXX")
trap 'c rm -rf "$work"' EXIT
c chmod 0700 "$work"

if [ ! -x /usr/bin/curl ]; then
  echo "curl is not installed, so nothing can be fetched: install curl, then run this again" >&2
  exit 1
fi
# `$1` into `$2`: over HTTPS alone, redirects too, within ten minutes, and bounded near `$3`,
# its size, whatever curl does. `--max-filesize` stops a body that says its length, and, from
# curl 8.4.0, one that doesn't. The file size limit (`ulimit -f`, a count of blocks, the first
# past `$3` the last) stops any other, on every curl: one 512-byte block past `$3` under `sh`,
# as POSIX counts blocks, and about twice `$3` in bash's own mode, should this be run by
# `bash`, whose blocks are 1024 bytes. (A pipe through `head` would bound it too, but `sh` here
# is POSIX's, with no `pipefail`: curl's failure would be lost, or read before it is known.)
# Every failure of curl's fails here; a body that ends short of `$3`, or past it within that
# bound, is `checked`'s to refuse.
fetched() {
  if ! ( ulimit -f "$(($3 / 512 + 1))"
         c curl -fsSL --proto =https --proto-redir =https --max-time 600 --max-filesize "$3" \
           -o "$2" "$1" ); then
    echo "$1 did not come whole, or came longer than release @VERSION@ says it is" >&2
    exit 1
  fi
}
# `$1`, `$4`: refused unless it is `$2` bytes, then unless its SHA-256 is `$3`.
checked() {
  if [ "$(c wc -c < "$1" | c tr -d ' ')" != "$2" ]; then
    echo "$4 is not the file release @VERSION@ names (its size differs)" >&2
    exit 1
  fi
  # shellcheck disable=SC2086 # `$digest` is a command and its arguments
  if [ "$(c $digest "$1" | c cut -d ' ' -f 1)" != "$3" ]; then
    echo "$4 is not the file release @VERSION@ names (its SHA-256 differs)" >&2
    exit 1
  fi
}

fetched "$url" "$work/node.tar.xz" "$size"
checked "$work/node.tar.xz" "$size" "$sum" "Node's tarball"
fetched "$base/installer.mjs" "$work/installer.mjs" '@INSTALLER_SIZE@'
checked "$work/installer.mjs" '@INSTALLER_SIZE@' '@INSTALLER_SHA256@' "installer.mjs"
c mkdir "$work/node"
c tar -xJf "$work/node.tar.xz" -C "$work/node" --strip-components=1 --no-same-owner
# Node's own fetch honours the network's proxy only when asked (`--use-env-proxy`, from Node
# 22.21.0), as curl does by itself: the release's files and the engines' packages are fetched
# by it. Its notice that the proxy's agent is experimental is not the user's to read.
c "$work/node/bin/node" --use-env-proxy --disable-warning=UNDICI-EHPA "$work/installer.mjs" \
  --release "$base" \
  --version '@VERSION@' --node "$work/node" --node-tarball "$work/node.tar.xz" "$@"
