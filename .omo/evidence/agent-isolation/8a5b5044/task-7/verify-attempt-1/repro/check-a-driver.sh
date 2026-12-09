#!/bin/sh
FH="$1"; S="$2"
for v in head t07; do for m in direct sbx trash; do
  printf 'scratch-secret\n' > "$FH/secret.txt"; rm -f "$FH/direct.txt" "$FH/via-sandbox-exec.txt"
  bun "$S" "$m" "$FH" "$v" 2>&1 | tail -1
done; done
rm -f "$FH/direct.txt" "$FH/via-sandbox-exec.txt" "$FH/secret.txt"
