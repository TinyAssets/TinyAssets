// The packaged app's own binary (`Contents/MacOS/<PRODUCT>`), in place of Electron's
// (`docs/decisions/untangle-2026-11/device-install-macos-signed.md` §8). It starts the app
// only when given no argument, then hands off to Electron's framework. Any argument is refused
// before Electron reads one: a switch that hands the app to a caller's program
// (`--renderer-cmd-prefix` …), and `--type=…`, which would start this binary as one of
// Chromium's children, running a caller's script under the app's signature, which the
// protected install's helper takes as the app. Chromium starts its children from the helper
// apps' binaries, never this one, and Finder, the Dock and `open` start it with none.
// `app-main.mjs` compiles it, `package.mjs` puts it in the app, and `guards/app-main.test.ts`
// runs it against a stand-in `ElectronMain` and holds it to Electron's own `main`.
//
// Against Electron's own `main` for the app's binary at the version pinned here
// (`shell/app/electron_main_mac.cc`, quoted whole in the log's research §5; its helper apps'
// steps are compiled out of the app's), call by call:
//   FixStdioStreams: made as `reopened`, by `open` where it uses `freopen`, on the same
//     three descriptors in the same order.
//   IsRunAsNodeEnabled, IsEnvSet, ElectronInitializeICUandStartNode: not made: no start as
//     Node, which the `RunAsNode` fuse turns off and this main never reads the env for.
//   ElectronMain: made, last.
// It adds one step before `ElectronMain`: any argument refused. Its `main` makes no early
// malloc zone registration, as Electron's has not since v28 (electron/electron#40128): the
// binary links the framework, so PartitionAlloc's zone could not be registered before it.
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

// Electron's entry, exported by its framework (`shell/app/electron_library_main.h`).
int ElectronMain(int argc, char *argv[]);

// Standard stream `fd` reopened on /dev/null if it is closed, as Electron's `FixStdioStreams`
// does, so no later file takes its descriptor (libuv issue 2062). `open` takes the lowest
// closed descriptor, which is `fd` as the three are reopened in order.
static void reopened(int fd, int flags) {
  struct stat st;
  if (fstat(fd, &st) < 0 && errno == EBADF) {
    (void)open("/dev/null", flags);
  }
}

int main(int argc, char *argv[]) {
  reopened(STDIN_FILENO, O_RDONLY);
  reopened(STDOUT_FILENO, O_WRONLY);
  reopened(STDERR_FILENO, O_WRONLY);
  // argv[0] is the binary itself; an empty argv is refused too.
  if (argc != 1) {
    fprintf(stderr, "%s\n", TA_REFUSED);
    return 1;
  }
  return ElectronMain(argc, argv);
}
