# Store COMMAND11 independent verification

- Scope: STORE-F1 truthful status/update and STORE-F2 TS2769 closure only. No producer source edits.
- Runtime: chatgpt-subscription / gpt-6-astra; observed through eval environment, no account inference.
- Baseline: 81416c5b95443ec17cdfd0f981e6b9312c04757b; approved plan 0e231d6f24dc32451fa357d9c207c85b7701a6fe512e72b8f7a81f868609338f.
- Preserve prior store.json verbatim as store-command10-history.json. Prior verdict remains needs-fix.
- Run the unchanged independent P1 real SQLite roundtrip once against the corrected contracts. Run only three changed lifecycle guards, shipped-schema deep equality, and two relevant B2 event assertions.
- Audit contract-repair/typecheck.log and current engine/run.ts. Reuse the full typecheck failure if the failing input remains unchanged; no broad repeat.
- Reuse unchanged Store transaction, owner/epoch, interruption, contention and mutation results from COMMAND10, and producer Store30. Inspect raw artifacts and match source hashes.
- Audit contract-repair mutation.log/mutation.json, actual source mutants and >=20% watcher denominator. No new behavioral tests planned, so no invented additional watcher denominator.
- Resource gate: per-command pre/post fseventsd and large Bun/Node RSS, vm_stat, swap and disk; total2/test2 shared slot, 90-second bound, background completion subscription.
- Cleanup: existing world harness closes SQLite then prints exact owned /private/tmp/attachment-store-* root and moves it to ~/.Trash. Check only those owned roots and command completion. Never inspect production home or protected containers.
- Stop: freeze store-command11.json after cleanup; update store.json as last artifact write.

## Exact planned command

```sh
cd "$HOME/Developer/zigmini-gateway-wt/attachments293-wave1-441e6fd3" && pressure() { printf 'PRESSURE %s\n' "$1"; date -u '+%Y-%m-%dT%H:%M:%SZ'; ps -axo pid,ppid,rss,comm | awk '$4 ~ /fseventsd$/ || ($3 >= 262144 && $4 ~ /(node|bun)$/) {n=split($4,a,"/"); print $1,$2,$3,a[n]}'; vm_stat; sysctl vm.swapusage; df -k .; }; pressure PRE; env -i HOME="$HOME" PATH="$PATH" USER="$USER" LOGNAME="$LOGNAME" SHELL="$SHELL" TMPDIR=/tmp LANG=en_US.UTF-8 bun run heavy test -- perl -e 'alarm shift; exec @ARGV' 90 bash -c 'bun test ./.omo/evidence/attachments-293/wave1/verification/store-command10-probes.test.ts --test-name-pattern "^P1 "; a=$?; printf "STORE_C11_ROUNDTRIP_EXIT=%s\n" "$a"; bun test test/unit/attachment-contract.test.ts --test-name-pattern "truthful initial|ready bound admission|failed and discarded|shipped client JSON schemas|^B2 "; b=$?; printf "STORE_C11_ASSERTIONS_EXIT=%s\n" "$b"; if [ "$a" != 0 ] || [ "$b" != 0 ]; then exit 1; fi'; rc=$?; pressure POST; printf 'STORE_C11_FOCUSED_EXIT=%s\n' "$rc"; exit "$rc"
```

