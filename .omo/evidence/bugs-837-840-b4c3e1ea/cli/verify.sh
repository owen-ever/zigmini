#!/bin/bash
# One heavy command for every check of this lane but the mutation run. usage: verify.sh <untouched checkout of 2cf61d5c9> <engine binary>
# Each check writes its own file beside this script, with the home written as ~.
cd "$(dirname "$0")/../../../.." || exit 1
here="$PWD/.omo/evidence/bugs-837-840-b4c3e1ea/cli"
base="$1"
engine="$2"
keep="$HOME/Documents/zigmini-output/records-b4c3e1ea/cli"
host() { echo "$(date '+%F %T') disk-free-GiB=$(df -k ~ | tail -1 | awk '{printf "%.1f",$4/1048576}') fseventsd-MB=$(ps -axo rss,comm | awk '/fseventsd/{printf "%.1f",$1/1024}')"; }
check() {
	local name="$1" dir="$2"
	shift 2
	{ echo "\$ $*"; echo "before: $(host)"; (cd "$dir" && "$@") 2>&1; echo "exit: $?"; echo "after: $(host)"; } | sed -e "s#$base#<base 2cf61d5c9>#g" -e "s#$HOME#~#g" > "$here/$name.txt"
	echo "$name $(grep '^exit:' "$here/$name.txt" | tail -1)"
}
check red-on-base "$base" bun test test/unit/cli-ports.test.ts test/unit/supervisor.test.ts test/unit/cli-setup.test.ts
check green "$PWD" bun test test/unit/{access-restart,bridge-plist-sync,cli-access,cli-doctor,cli-launchd,cli-migrate,cli-pair,cli-ports,cli-setup,consent,doctor-active-slot,lan-encrypted,onboarding-server,rotate-main,schema-guard,security-import,security-scan-cli,security-scan-cli-probe,service-watch,setup-hint,setup-wizard,supervisor,update-handoff,update-handoff-health,update-helper,windows-doctor,windows-phone,windows-services,windows-setup,windows-start,windows-unsupported,windows-update}.test.ts
check typecheck "$PWD" bun run typecheck
check real-mac-before "$PWD" bun "$here/real-mac.ts" "$base" "$engine" "$keep"
check real-mac-after "$PWD" bun "$here/real-mac.ts" "$PWD" "$engine" "$keep"
