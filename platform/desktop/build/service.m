// The one tool of the protected install's service bundle, `TinyAssets Helper.app`
// (`docs/decisions/untangle-2026-11/device-install-macos-signed.md`; `install/system.ts`
// `SERVICE`), its bundle's main executable, so `SMAppService` finds the daemon's plist in this
// bundle. Built on a Mac by `service.mjs`, which names the install's paths (`TA_ROOT`,
// `TA_BUNDLE`, `TA_RUNTIME`, `TA_HELPER`, `TA_PLIST`) from `system.ts` and `proof.ts`:
//
//   tinyassets-service register    the helper's daemon registered (as the user who asks):
//                                  prints its state, and exits 0 enabled, 2 awaiting an
//                                  administrator's approval in Login Items, else 1
//   tinyassets-service unregister  the daemon unregistered
//   tinyassets-service status      prints `not-registered`, `enabled`, `requires-approval` or
//                                  `not-found`
//   tinyassets-service approve     System Settings opened at Login Items
//   tinyassets-service peer <requirement>
//                                  exits 0 only when the peer of the socket at descriptor 3
//                                  satisfies the code-signing requirement: its audit token,
//                                  taken when it connected (`LOCAL_PEERTOKEN`), names its code
//                                  (`SecCodeCopyGuestWithAttributes`), which is checked
//                                  (`SecCodeCheckValidity`); else says why and exits 1
//   tinyassets-service daemon      as the daemon, as root, only from the bundle in the
//                                  install's root: the install's runtime on the helper
//                                  (`execv`), so a copy of this bundle elsewhere starts nothing
#import <Foundation/Foundation.h>
#import <Security/Security.h>
#import <ServiceManagement/ServiceManagement.h>

#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <unistd.h>

#if !defined(TA_ROOT) || !defined(TA_BUNDLE) || !defined(TA_RUNTIME) || !defined(TA_HELPER) \
    || !defined(TA_PLIST)
#error "service.mjs names the install's paths"
#endif

static const char *const BUNDLE_PATH = TA_ROOT "/" TA_BUNDLE;

/** The daemon's service, by its plist in this bundle's `Contents/Library/LaunchDaemons`. */
static SMAppService *service(void) {
  return [SMAppService daemonServiceWithPlistName:@TA_PLIST];
}

static const char *stateOf(SMAppServiceStatus status) {
  switch (status) {
    case SMAppServiceStatusNotRegistered: return "not-registered";
    case SMAppServiceStatusEnabled: return "enabled";
    case SMAppServiceStatusRequiresApproval: return "requires-approval";
    case SMAppServiceStatusNotFound: return "not-found";
  }
  return "unknown";
}

/** `what` said with the Security framework's words for `status`; 1. */
static int refused(const char *what, OSStatus status) {
  CFStringRef words = SecCopyErrorMessageString(status, NULL);
  fprintf(stderr, "%s: %s (%d)\n", what,
          words == NULL ? "no message" : [(__bridge NSString *)words UTF8String], (int)status);
  if (words != NULL) {
    CFRelease(words);
  }
  return 1;
}

static int peer(const char *requirement) {
  struct stat st;
  if (fstat(3, &st) != 0 || !S_ISSOCK(st.st_mode)) {
    fprintf(stderr, "descriptor 3 is not a socket\n");
    return 1;
  }
  audit_token_t token;
  socklen_t size = sizeof(token);
  if (getsockopt(3, SOL_LOCAL, LOCAL_PEERTOKEN, &token, &size) != 0 || size != sizeof(token)) {
    perror("the peer's audit token (LOCAL_PEERTOKEN)");
    return 1;
  }
  NSData *audit = [NSData dataWithBytes:&token length:sizeof(token)];
  NSDictionary *guest = @{(__bridge NSString *)kSecGuestAttributeAudit: audit};
  SecCodeRef code = NULL;
  OSStatus status = SecCodeCopyGuestWithAttributes(NULL, (__bridge CFDictionaryRef)guest,
                                                   kSecCSDefaultFlags, &code);
  if (status != errSecSuccess) {
    return refused("the peer's code is not found", status);
  }
  SecRequirementRef wanted = NULL;
  status = SecRequirementCreateWithString(
      (__bridge CFStringRef)[NSString stringWithUTF8String:requirement], kSecCSDefaultFlags,
      &wanted);
  if (status != errSecSuccess) {
    CFRelease(code);
    return refused("the requirement is not one", status);
  }
  status = SecCodeCheckValidity(code, kSecCSDefaultFlags, wanted);
  CFRelease(wanted);
  CFRelease(code);
  if (status != errSecSuccess) {
    return refused("the peer is not the code required", status);
  }
  printf("satisfied\n");
  return 0;
}

static int daemonRun(void) {
  char real[PATH_MAX];
  const char *bundle = [[[NSBundle mainBundle] bundlePath] fileSystemRepresentation];
  if (getuid() != 0 || realpath(bundle, real) == NULL || strcmp(real, BUNDLE_PATH) != 0) {
    fprintf(stderr, "the daemon runs as root from %s alone, not %s\n", BUNDLE_PATH, bundle);
    return 1;
  }
  char *const argv[] = {TA_ROOT "/" TA_RUNTIME, TA_ROOT "/" TA_HELPER, NULL};
  execv(argv[0], argv);
  perror("the helper did not start");
  return 1;
}

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    const char *verb = argc > 1 ? argv[1] : "";
    if (strcmp(verb, "peer") == 0 && argc == 3) {
      return peer(argv[2]);
    }
    if (strcmp(verb, "daemon") == 0 && argc == 2) {
      return daemonRun();
    }
    if (strcmp(verb, "status") == 0 && argc == 2) {
      printf("%s\n", stateOf(service().status));
      return 0;
    }
    if (strcmp(verb, "register") == 0 && argc == 2) {
      NSError *error = nil;
      BOOL done = [service() registerAndReturnError:&error];
      SMAppServiceStatus status = service().status;
      printf("%s\n", stateOf(status));
      if (status == SMAppServiceStatusEnabled) {
        return 0;
      }
      if (status == SMAppServiceStatusRequiresApproval) {
        return 2;
      }
      if (!done) {
        fprintf(stderr, "%s\n", error.description.UTF8String);
      }
      return 1;
    }
    if (strcmp(verb, "unregister") == 0 && argc == 2) {
      NSError *error = nil;
      if (![service() unregisterAndReturnError:&error]) {
        fprintf(stderr, "%s\n", error.description.UTF8String);
        return 1;
      }
      return 0;
    }
    if (strcmp(verb, "approve") == 0 && argc == 2) {
      [SMAppService openSystemSettingsLoginItems];
      return 0;
    }
    fprintf(stderr, "usage: tinyassets-service register|unregister|status|approve|daemon, "
                    "or peer <requirement> with the client's socket at descriptor 3\n");
    return 64;
  }
}
