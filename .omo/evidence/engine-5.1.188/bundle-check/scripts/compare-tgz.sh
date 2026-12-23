#!/bin/sh
set -eu
if [ "$#" -ne 3 ]; then echo "usage: compare-tgz.sh <built.tgz> <npm.tgz> <new-empty-workdir>"; exit 2; fi
A="$1"; B="$2"; W="$3"
if [ -e "$W" ]; then echo "workdir exists: refuse"; exit 2; fi
mkdir -p "$W/a" "$W/b"
tar -xzf "$A" -C "$W/a"
tar -xzf "$B" -C "$W/b"
sums() { (cd "$1" && find . -type f -print0 | xargs -0 shasum -a 256 | awk '{h=$1; $1=""; sub(/^ +/, ""); print $0 "\t" h}' | sort); }
sums "$W/a" > "$W/a.sums"
sums "$W/b" > "$W/b.sums"
cut -f1 "$W/a.sums" > "$W/a.files"
cut -f1 "$W/b.sums" > "$W/b.files"
comm -23 "$W/a.files" "$W/b.files" > "$W/only-a.txt"
comm -13 "$W/a.files" "$W/b.files" > "$W/only-b.txt"
comm -12 "$W/a.sums" "$W/b.sums" | cut -f1 > "$W/same.txt"
comm -12 "$W/a.files" "$W/b.files" > "$W/both.txt"
comm -23 "$W/both.txt" "$W/same.txt" > "$W/different.txt"
count() { wc -l < "$1" | tr -d ' '; }
echo "BYTES a=$(wc -c < "$A" | tr -d ' ') b=$(wc -c < "$B" | tr -d ' ')"
echo "FILES a=$(count "$W/a.files") b=$(count "$W/b.files")"
echo "SAME $(count "$W/same.txt")"
echo "DIFFERENT $(count "$W/different.txt")"
echo "ONLY_A $(count "$W/only-a.txt")"
echo "ONLY_B $(count "$W/only-b.txt")"
echo "--- different (first 25)"; head -25 "$W/different.txt"
echo "--- only in a (first 15)"; head -15 "$W/only-a.txt"
echo "--- only in b (first 15)"; head -15 "$W/only-b.txt"
echo "COMPARE_DONE"
