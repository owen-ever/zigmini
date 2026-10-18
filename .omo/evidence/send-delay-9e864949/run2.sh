#!/bin/bash
# usage: run2.sh <label> <codeDir> <dbsnapshot>
L=$1; C=$2; SNAP=$3; H=/tmp/zgw-cpu-9e86.bh3d/h-$L; A=/tmp/zgw-cpu-9e86.bh3d/agent-$L
rm -rf $H $A; mkdir -p $H/data $H/sessions $H/secrets $H/run $H/logs $H/omo $A /tmp/zgw-cpu-9e86.bh3d/prof-$L
cp $SNAP $H/data/gateway.sqlite
cp ~/.zigmini/consent.json ~/.zigmini/access.json $H/
ln -s ~/.zigmini/omo/5.1.30-zgw $H/omo/5.1.30-zgw; ln -s 5.1.30-zgw $H/omo/current
S=/Users/janos/.zigmini-gateway/omo-agent/sessions
cp $S/zgw-main-20261014T140134Z-0cf6d392.jsonl $S/zgw-work-5201b4cb734fbb6c6ed1b27a8bd39b76d89dad6198931f03b3b60acd93f1fcf9.jsonl $S/zgw-work-012b3c1eba615cd29c93f5df593837177464b8c7906bb464c62fba4d76a0ba7b.jsonl $S/zgw-work-12f4245d43dddd97c8c5186a13e6bf23b648afa4b6937b405cea4a77d63f11d1.jsonl $H/sessions/
env -i HOME=$HOME PATH=$PATH bun /tmp/zgw-cpu-9e86.bh3d/scripts/rewrite.ts $H/data/gateway.sqlite /Users/janos/.zigmini-gateway/omo-agent/sessions $H/sessions
E="env -i HOME=$HOME PATH=$PATH BUN_INSTALL=$HOME/.bun ZIGMINI_HOME=$H ZIGMINI_LAUNCHD_PREFIX=test.zgw9e86 ZGW_OMO_AGENT_DIR=$A ZGW_PORT=18870 ZGW_LAN_PORT=0 ZGW_OMO_PORT=18879 ZGW_OMO_URL=ws://127.0.0.1:18879 ZGW_STT_PORT=18877 ZGW_TTS_PORT=18878 ZGW_OMO_PERMISSION_PRESET=read-only ZIGMINI_REGISTRY_URL=http://127.0.0.1:9"
$E bun $C/host/omo-bridge/bridge.ts > $H/logs/bridge.log 2>&1 &
BP=$!
sleep 8
$E bun --cpu-prof --cpu-prof-dir=/tmp/zgw-cpu-9e86.bh3d/prof-$L $C/src/main.ts > $H/logs/gw.log 2>&1 &
GP=$!
echo "[$L] bridge=$BP gateway=$GP start $(date +%T)"
for i in 1 2 3 4; do sleep 10; echo "[$L] t=$((i*10))s $(ps -o pcpu=,time=,rss= -p $GP)"; done
env -i HOME=$HOME PATH=$PATH bun /tmp/zgw-cpu-9e86.bh3d/scripts/probe.ts 18870 $L 2>&1
for i in 1 2 3 4 5 6; do sleep 10; echo "[$L] idle+$((i*10))s $(ps -o pcpu=,time=,rss= -p $GP)"; done
kill -INT $GP; for i in 1 2 3 4 5; do kill -0 $GP 2>/dev/null || break; sleep 1; done; kill -9 $GP 2>/dev/null
kill -TERM $BP; for i in 1 2 3 4 5 6 7 8 9 10; do kill -0 $BP 2>/dev/null || break; sleep 1; done; kill -9 $BP 2>/dev/null
sleep 1; pkill -f "$H" ; pkill -f "$A"; sleep 1; pgrep -fl "$H|$A" || echo "[$L] no leftover processes"
echo "[$L] gw log:"; grep -v recovery_receipt $H/logs/gw.log | tail -25 | cut -c1-300
echo "[$L] unresolved count: $(grep -c unresolved_work_commands $H/logs/gw.log)  receipts: $(grep -c recovery_receipt $H/logs/gw.log)"
echo "[$L] bridge log tail:"; tail -8 $H/logs/bridge.log | cut -c1-300
ls -la /tmp/zgw-cpu-9e86.bh3d/prof-$L
