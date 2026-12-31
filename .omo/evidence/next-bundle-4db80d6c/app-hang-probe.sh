#!/bin/sh
# In the container: <name> <seconds without a line before it looks> <gradle arguments>. A quiet run leaves its threads and its heap, and ends.
name=$1; patience=$2; shift 2
export PROBE_OUT=/work/app/build/probe/$name
rm -rf "$PROBE_OUT"; mkdir -p "$PROBE_OUT"
workers() { for p in $(ls /proc | grep -E '^[0-9]+$'); do cat /proc/$p/cmdline 2>/dev/null | tr '\0' ' ' | grep -q GradleWorkerMain && echo $p; done; }
gradle --console=plain -I /work/app/build/probe/probe.gradle "$@" >"$PROBE_OUT/log.txt" 2>&1 &
g=$!; quiet=0; last=-1
while kill -0 $g 2>/dev/null; do
	sleep 5
	size=$(stat -c %s "$PROBE_OUT/log.txt"); [ "$size" = "$last" ] && quiet=$((quiet + 5)) || quiet=0; last=$size
	rss=$(for p in $(workers); do grep VmRSS /proc/$p/status | tr -dc 0-9; echo -n ' '; done)
	echo "$(date +%T) quiet=$quiet workers_rss_kb=$rss cgroup=$(cat /sys/fs/cgroup/memory.current 2>/dev/null) stat=$(grep -E "^(anon|file|pgmajfault|workingset_refault_file|pgscan) " /sys/fs/cgroup/memory.stat 2>/dev/null | tr " \n" "=,") events=$(tr " \n" "=," </sys/fs/cgroup/memory.events 2>/dev/null) gradle_kb=$(grep VmRSS /proc/$g/status 2>/dev/null | tr -dc 0-9) last=$(grep -E 'STARTED$' "$PROBE_OUT/log.txt" | tail -1)" >>"$PROBE_OUT/memory.txt"
	if [ $quiet -ge $patience ] && grep -q STARTED "$PROBE_OUT/log.txt"; then
		for p in $(workers); do timeout 60 jcmd $p GC.heap_info; timeout 60 jcmd $p Thread.print; timeout 90 jcmd $p GC.class_histogram | head -80; done >"$PROBE_OUT/stuck.txt" 2>&1
		echo "PROBE $name stuck for $quiet s"; kill $g; for p in $(workers); do kill -9 $p; done; exit 99
	fi
done
wait $g; code=$?; echo "PROBE $name gradle exit $code"; exit $code
