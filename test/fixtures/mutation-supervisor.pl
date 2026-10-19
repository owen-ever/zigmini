# Bug 133/137 supervisor for the mutation runners (test/fixtures/mutation.ts `supervised`). Not a mutation region: it is the
# safety boundary for mutants of the runners.
# Usage: perl mutation-supervisor.pl <cleanup paths...> -- <command...>
# Forks the command into its own process group with stdin from /dev/null, then waits (woken by SIGCHLD through a self-pipe)
# until the command exits or this process's stdin (a pipe from the parent) reaches end of file because the parent died.
# On a parent death, or SIGINT/SIGTERM/SIGHUP, it stops and kills the command's whole tree (also descendants that moved to
# their own group); on an exit it kills the command's group. Then it removes the cleanup paths and ends like the command.
# Bug 137: a cleanup path is removed only when its real path is a dir named zgw-mutant-* under /tmp or /var/folders; any
# other path is refused and left alone, whatever the caller passed.
use strict;
use POSIX ":sys_wait_h";
use File::Path "remove_tree";
use Cwd "abs_path";
use IO::Select;

my @clean;
while (@ARGV) { my $arg = shift @ARGV; last if $arg eq "--"; push @clean, $arg; }
my @safe;
for my $path (@clean) {
	my $real = abs_path($path);
	if (defined $real and -d $real and $real =~ m{^(?:/private)?(?:/tmp|/var/folders)/} and $real =~ m{/zgw-mutant-[^/]+$}) {
		push @safe, $real;
	} elsif (-e $path) {
		print STDERR "mutation_temp_refused: $path\n";
	}
}

my ($status, $gone);
pipe(my $wake, my $waker) or die "pipe: $!";
$SIG{CHLD} = sub { syswrite($waker, "\n") };
$SIG{$_} = sub { $gone = "signal"; syswrite($waker, "\n") } for qw(INT TERM HUP);
my $pid = fork() // die "fork: $!";
unless ($pid) { setpgrp; open(STDIN, "<", "/dev/null"); exec @ARGV or die "exec: $!"; }
setpgrp($pid, $pid);
my $ready = IO::Select->new(\*STDIN, $wake);
for (;;) {
	if (waitpid($pid, WNOHANG) == $pid) { $status = $?; last; }
	last if $gone;
	for ($ready->can_read) { if ($_ == $wake) { scalar <$wake> } elsif (eof(STDIN)) { $gone = "parent" } }
}
if ($gone) {
	my %tree = ($pid => "root");
	for my $round (qw(first second third)) {
		my %parent;
		for (`/bin/ps -A -o pid=,ppid=`) { my ($p, $pp) = split; $parent{$p} = $pp; }
		for (my $grew = "yes"; $grew;) { $grew = ""; for (keys %parent) { next unless $tree{$parent{$_}}; $grew = "yes" unless $tree{$_}++; } }
		kill "STOP", keys %tree;
	}
	for (keys %tree) { kill "KILL", -$_; kill "KILL", $_; }
	wait;
} else {
	kill "KILL", -$pid;
}
remove_tree(@safe);
exit if $gone;
$SIG{$_} = "DEFAULT" for qw(INT TERM HUP);
kill WTERMSIG($status), $$ if WIFSIGNALED($status);
exit WEXITSTATUS($status);
