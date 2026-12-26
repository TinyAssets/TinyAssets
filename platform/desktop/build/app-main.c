// The packaged app's own binary (`Contents/MacOS/<PRODUCT>`), in place of Electron's
// (`docs/decisions/untangle-2026-11/device-install-macos-signed.md` §8). It starts the app
// only when given no argument, then hands off to Electron's framework as Electron's own main
// does (`shell/app/electron_main_mac.cc`), less its start as Node, which the `RunAsNode` fuse
// turns off. Any argument is refused before Electron reads one: a switch that hands the app to
// a caller's program (`--renderer-cmd-prefix` …), and `--type=…`, which would start this
// binary as one of Chromium's children, running a caller's script under the app's signature,
// which the protected install's helper takes as the app. Chromium starts its children from the
// helper apps' binaries, never this one, and Finder, the Dock and `open` start it with none.
// `app-main.mjs` compiles it, `package.mjs` puts it in the app, and
// `guards/app-main.test.ts` runs it against a stand-in `ElectronMain`.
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
