# The loopback interface of the caller's network namespace brought up, as a sandbox's own
# network has it: a fresh namespace's `lo` is down. By the kernel's ioctls on a socket, so no
# iproute2 is needed (perl is already each box's init). Run by each box (`box.sh`) and by the
# suite's preflight (`root-tests.mjs`), so a host that cannot fails there, loudly.
use strict;
use Socket;

# <linux/sockios.h> and <net/if.h>: a struct ifreq is the name (16 bytes), then a 24-byte union
# whose first field here is the flags.
my ($SIOCGIFFLAGS, $SIOCSIFFLAGS, $IFF_UP) = (0x8913, 0x8914, 0x1);
socket(my $socket, AF_INET, SOCK_DGRAM, 0) or die "loopback: no socket: $!\n";
my $request = pack("a16 s x22", "lo", 0);
ioctl($socket, $SIOCGIFFLAGS, $request) or die "loopback: lo's flags not read: $!\n";
my (undef, $flags) = unpack("a16 s", $request);
ioctl($socket, $SIOCSIFFLAGS, pack("a16 s x22", "lo", $flags | $IFF_UP))
  or die "loopback: lo not brought up: $!\n";
