#!/bin/bash
# usage: mut.sh <label> <file> <python-literal-old> <python-literal-new> <test file...>
R=~/Developer/zigmini-gateway-wt/t30-verify1-root; W=~/Developer/zigmini-gateway-wt/agent-isolation-8a5b5044-w5-t30; T=$R/tree
label=$1; f=$2; old=$3; new=$4; shift 4
run() { (cd $T && env -i HOME=$HOME PATH=$PATH USER=$USER LOGNAME=$LOGNAME SHELL=$SHELL TMPDIR=$TMPDIR LANG=en_US.UTF-8 PI_SESSION_FILE=$PI_SESSION_FILE ZGW_OMO_BIN=$R/zgw-contract-engine/5.1.79-3818f32753508e48/omo/5.1.79-zgw.11/node_modules/.bin/omo ZGW_CONTRACT_ENGINE_CACHE=$R/zgw-contract-engine perl -e 'alarm shift; exec @ARGV' 600 bun test "$@" 2>&1); }
echo "=== $label BASELINE $(date +%T)"; run "$@" | grep -E "^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran |error:" | head -20
python3 - "$T/$f" "$old" "$new" <<'PY'
import sys; p,o,n=sys.argv[1:4]; s=open(p).read(); assert s.count(o)==1,('count',s.count(o)); open(p,'w').write(s.replace(o,n))
print('MUTATED',p.split('/tree/')[1],repr(o),'->',repr(n))
PY
echo "=== $label MUTANT $(date +%T)"; run "$@" | grep -E "^\(fail\)|^ *[0-9]+ (pass|fail)$|^Ran |AssertionError|Expected|error:" | head -20
cp $W/$f $T/$f; cmp $W/$f $T/$f && echo "RESTORED $f"
