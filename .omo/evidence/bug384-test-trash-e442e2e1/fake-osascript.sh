#!/bin/sh
# Fake osascript for bug 384: records argv and the write permission state of the target folder, never calls Finder.
log="$ZGW_FAKE_OSASCRIPT_LOG"
target=$(printf '%s\n' "$@" | sed -n 's/.*POSIX file "\(.*\)".*/\1/p' | head -1)
{
  printf 'CALL'; for a in "$@"; do printf ' [%s]' "$a"; done; printf '\n'
  printf 'TARGET %s exists=%s\n' "$target" "$([ -e "$target" ] && echo yes || echo no)"
  printf 'NOT_WRITABLE_COUNT %s\n' "$(find "$target" ! -perm -u+w 2>/dev/null | wc -l | tr -d ' ')"
  find "$target" ! -perm -u+w -exec ls -ldO {} \; 2>/dev/null | sed 's/^/NOT_WRITABLE /'
  printf 'ENTRY_COUNT %s\n' "$(find "$target" 2>/dev/null | wc -l | tr -d ' ')"
} | sed "s#$HOME#~#g; s#$TMPDIR#\$TMPDIR/#g" >> "$log"
exit 0
