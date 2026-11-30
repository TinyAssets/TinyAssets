#!/bin/sh
# The protected install's one entry, run as root: by the app through `pkexec`, or by hand with
# plain `sudo` (`device-root-install.md`, "Slice 1, as built"; `env.ts`):
#
#   sudo sh out/installer.sh [--node <node> | --electron <app>] [--uid <uid>]
#                            [--runtime <node>] [--no-unit]
#
# It starts the installer's Node on a clean environment (`env -i`). Of the caller's variables,
# only who asked and the network's way out pass, so nothing a `sudo -E` carries (NODE_OPTIONS,
# TAR_OPTIONS, XZ_DEFAULTS, npm's settings) reaches root's Node or anything it starts. Before
# that it runs no command: only assignments, `case` (a reserved word), `shift` and `exec`
# (special builtins), none of which a function the caller's environment carries can replace.
# The Node is `--node`'s, the app's own binary run as Node (`--electron`), or the system's,
# found on the clean PATH by `env` itself.
node=node
electron=
case "${1-}" in
  --node) node=$2; shift 2 ;;
  --electron) node=$2; electron=ELECTRON_RUN_AS_NODE=1; shift 2 ;;
esac
case "$0" in
  */*) here=${0%/*} ;;
  *) here=. ;;
esac
exec /usr/bin/env -i \
  PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root LANG=C.UTF-8 \
  ${electron:+"$electron"} \
  ${SUDO_UID+"SUDO_UID=$SUDO_UID"} ${PKEXEC_UID+"PKEXEC_UID=$PKEXEC_UID"} \
  ${HTTPS_PROXY+"HTTPS_PROXY=$HTTPS_PROXY"} ${HTTP_PROXY+"HTTP_PROXY=$HTTP_PROXY"} \
  ${NO_PROXY+"NO_PROXY=$NO_PROXY"} ${https_proxy+"https_proxy=$https_proxy"} \
  ${http_proxy+"http_proxy=$http_proxy"} ${no_proxy+"no_proxy=$no_proxy"} \
  ${NODE_EXTRA_CA_CERTS+"NODE_EXTRA_CA_CERTS=$NODE_EXTRA_CA_CERTS"} \
  ${SSL_CERT_FILE+"SSL_CERT_FILE=$SSL_CERT_FILE"} ${SSL_CERT_DIR+"SSL_CERT_DIR=$SSL_CERT_DIR"} \
  "$node" "$here/installer.mjs" "$@"
