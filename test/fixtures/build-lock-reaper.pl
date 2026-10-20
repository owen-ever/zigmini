# Bug 141 supervisor for the build-lock test sandbox (test/unit/android-build-lock.guards.ts). Not a mutation region.
# Usage: perl build-lock-reaper.pl <sandbox dir>, with stdin a pipe from the test process.
# Prints READY, then waits until stdin reaches end of file: the test closed it, or the test process died (SIGKILL,
# a time limit). Then it SIGKILLs every other process whose command line names a path inside the sandbox (build.sh,
# its subshells, the fake docker), until none is left, and removes the sandbox.
# The sandbox must really be a dir named zgw-build-lock-* under /tmp or /var/folders; any other path is refused.
use strict;
use Cwd "abs_path";
use File::Path "remove_tree";

my $dir = shift // "";
my $real = abs_path($dir);
unless (defined $real and -d $real and $real =~ m{^(?:/private)?(?:/tmp|/var/folders)/} and $real =~ m{/zgw-build-lock-[^/]+$}) {
	print STDERR "build_lock_reaper_refused: $dir\n";
	exit 2;
}
$SIG{$_} = "IGNORE" for qw(INT HUP PIPE);
$| = 1;
print "READY\n";
1 while sysread(STDIN, my $buffer, 4096);

(my $bare = $real) =~ s{^/private}{};
my @names = ("$bare/", "/private$bare/");
for my $round (1 .. 50) {
	my @left;
	for (`/bin/ps -axo pid=,command=`) {
		my ($pid, $command) = /^\s*(\d+)\s(.*)$/ or next;
		next if $pid == $$;
		push @left, $pid if grep { index($command, $_) >= 0 } @names;
	}
	last unless @left;
	kill "KILL", @left;
	select(undef, undef, undef, 0.05);
}
remove_tree($real);
