# Bug 133/137 supervisor for the mutation runners (test/fixtures/mutation.ts `supervised`). Not a mutation region: it is the
# safety boundary for mutants of the runners.
# Usage: perl mutation-supervisor.pl [--leaf <limit ms>] <cleanup paths...> -- <command...>
# Forks the command into its own process group with stdin from /dev/null, then waits (woken by SIGCHLD through a self-pipe)
# until the command exits or this process's stdin (a pipe from the parent) reaches end of file because the parent died.
# On a parent death, or SIGINT/SIGTERM/SIGHUP, it stops and kills the command's whole tree (also descendants that moved to
# their own group); on an exit it kills the command's group. Then it removes the cleanup paths and ends like the command.
# Leaf mode forbids descendants and uses only the PID and exit status of its own child.
# Bug 137: a cleanup path is removed only when its real path is a dir named zgw-mutant-* under /tmp or /var/folders; any
# other path is refused and left alone, whatever the caller passed.
use strict;
use POSIX qw(:sys_wait_h SIGKILL);
use File::Path "remove_tree";
use Cwd "abs_path";
use IO::Select;
use Time::HiRes "alarm";

my $leaf = @ARGV && $ARGV[0] eq "--leaf";
my $leaf_limit;
if ($leaf) {
	shift @ARGV;
	die "mutation_leaf_requires_darwin\n" if $^O ne "darwin";
	$leaf_limit = shift @ARGV;
	die "mutation_leaf_invalid_limit\n" unless defined $leaf_limit && $leaf_limit =~ /^\d+(?:\.\d+)?$/ && $leaf_limit > 0;
}
my @clean;
while (@ARGV) { my $arg = shift @ARGV; last if $arg eq "--"; push @clean, $arg; }
my @safe;
for my $path (@clean) {
	my $real = abs_path($path);
	if (defined $real and -d $real and $real =~ m{^(?:/private)?(?:/tmp|/var/folders)/} and $real =~ m{/zgw-mutant-[^/]+$}) {
		push @safe, $real;
	} elsif ($leaf) {
		die "mutation_leaf_cleanup_refused\n";
	} elsif (-e $path) {
		print STDERR "mutation_temp_refused: $path\n";
	}
}

my ($status, $gone);
pipe(my $wake, my $waker) or die "pipe: $!";
$SIG{CHLD} = sub { syswrite($waker, "\n") };
$SIG{$_} = sub { $gone = "signal"; syswrite($waker, "\n") } for qw(INT TERM HUP);
$SIG{ALRM} = sub { $gone //= "timeout"; syswrite($waker, "\n") } if $leaf;
my $pid = fork() // die "fork: $!";
unless ($pid) {
	setpgrp unless $leaf;
	open(STDIN, "<", "/dev/null") or die "open /dev/null: $!";
	# A leaf cannot create descendants. Only the supervisor's own fork is ever signalled or waited on.
	unshift @ARGV, "/usr/bin/sandbox-exec", "-p", "(version 1)(allow default)(deny process-fork)(deny network-outbound)" if $leaf;
	exec @ARGV or die "exec: $!";
}
setpgrp($pid, $pid) unless $leaf;
alarm($leaf_limit / 1000) if $leaf;
my $ready = IO::Select->new(\*STDIN, $wake);
for (;;) {
	my $reaped = waitpid($pid, WNOHANG);
	if ($reaped == $pid) { $status = $?; last; }
	die "mutation_leaf_wait_failed: $!\n" if $leaf && $reaped == -1 && !$!{EINTR};
	last if $gone;
	for ($ready->can_read) { if ($_ == $wake) { scalar <$wake> } elsif (eof(STDIN)) { $gone = "parent" } }
}
if ($leaf) {
	alarm(0);
	my $deadline_kill = 0;
	if (!defined $status) {
		my $sent = kill "KILL", $pid;
		die "mutation_leaf_signal_failed: $!\n" unless $sent || $!{ESRCH};
		my $reaped;
		do { $reaped = waitpid($pid, 0); } while ($reaped == -1 && $!{EINTR});
		die "mutation_leaf_wait_failed: $!\n" unless $reaped == $pid;
		$status = $?;
		$deadline_kill = $sent && WIFSIGNALED($status) && WTERMSIG($status) == SIGKILL;
	}
	my $errors;
	remove_tree(@safe, {error => \$errors}) if @safe;
	die "mutation_leaf_cleanup_failed\n" if ($errors && @$errors) || grep { -e $_ || -l $_ } @safe;
	# A deadline that races a normal exit must not turn that exit into a timeout verdict.
	my $reason = "exited";
	if ($gone) {
		$reason = "interrupted" if $gone ne "timeout";
		$reason = "timeout" if $gone eq "timeout" && $deadline_kill;
	}
	print STDERR "\nZGW_MUTANT_LEAF_CLEANUP $reason\n";
	exit 124 if $reason ne "exited";
	$SIG{$_} = "DEFAULT" for qw(INT TERM HUP);
	kill WTERMSIG($status), $$ if WIFSIGNALED($status);
	exit WEXITSTATUS($status);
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
