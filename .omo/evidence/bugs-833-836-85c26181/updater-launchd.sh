#!/bin/sh
# Bug 835 with the real launchd: updater-launchd.sh <unchanged source> <fixed source>. Only jobs below the prefix are touched.
set -u
P=dev.zgwtest.w85c26181; U=$(id -u); D=$(cd "$(mktemp -d)" && pwd -P)
clean() {
	touch "$D/go"
	launchctl bootout "gui/$U/$P.updater" 2>/dev/null
	rm -rf "$D"
}
trap clean EXIT
trap 'exit 1' HUP INT TERM
jobs() { launchctl list | awk '$3 ~ /^com\.zigmini\./ { print $1, $3 }' | sort -k2; }
jobs > "$D/before"
mkdir -p "$D/home/run" "$D/home/logs" "$D/pkg/src/cli"
cat > "$D/pkg/src/cli/main.ts" <<EOF
import { existsSync } from "node:fs";
setInterval(() => { if (existsSync("$D/go")) process.exit(0); }, 50);
setTimeout(() => process.exit(9), 120_000);
EOF
cat > "$D/run.ts" <<'EOF'
import { writeFileSync, rmSync } from "node:fs";
const [root, base, prefix] = process.argv.slice(2) as [string, string, string];
const launchd = await import(`${root}/src/cli/launchd.ts`);
const { runtimePaths } = await import(`${root}/src/runtime/paths.ts`);
const env = { HOME: base, ZIGMINI_HOME: `${base}/home`, ZIGMINI_LAUNCHD_PREFIX: prefix, LANG: "en_US.UTF-8" };
const ctx = { packageRoot: `${base}/pkg`, bunPath: process.execPath, paths: runtimePaths(env, () => false), env, userHome: base, uid: process.getuid!() };
const deps = launchd.systemDeps();
const label = `${prefix}.updater`;
const pid = () => launchd.agentState(deps, ctx, label).pid as number | null;
const job = () => launchd.updaterJob?.(deps, ctx, "npm", "darwin") ?? "not asked";
const until = async (what: string, ok: () => boolean) => {
	for (const end = Date.now() + 20_000; !ok(); await Bun.sleep(50)) if (Date.now() > end) throw new Error(`no ${what} in 20 s`);
};
rmSync(`${base}/go`, { force: true });
console.log("no job yet:", await job());
console.log("first start:", await launchd.launchUpdater(deps, ctx, "darwin") ?? "accepted");
await until("process", () => pid() !== null);
const first = pid()!;
console.log("helper runs:", await job());
const second = await launchd.launchUpdater(deps, ctx, "darwin");
console.log("second start:", second === null ? "accepted" : second.replaceAll(String(first), "<pid>"));
await until("process", () => pid() !== null);
console.log("the first helper:", pid() === first && deps.alive(first) ? "keeps its pid and runs" : "was ended, another process took its place");
writeFileSync(`${base}/go`, "");
await until("end", () => pid() === null);
console.log("helper ended, job still loaded:", launchd.agentState(deps, ctx, label).loaded, await job());
console.log("start after the end:", await launchd.launchUpdater(deps, ctx, "darwin") ?? "accepted");
await until("end", () => pid() === null);
deps.launchctl(["bootout", `gui/${ctx.uid}/${label}`]);
await until("bootout", () => !launchd.agentState(deps, ctx, label).loaded);
EOF
code=0
for root in "$1" "$2"; do
	[ "$root" = "$1" ] && echo "== unchanged code" || echo "== fixed code"
	bun "$D/run.ts" "$root" "$D" "$P" || code=1
done
echo "== after"
echo "jobs with the prefix: $(launchctl list | grep -c "$P")"
jobs > "$D/after"
if cmp -s "$D/before" "$D/after"; then echo "com.zigmini.* jobs and pids: same as before ($(wc -l < "$D/after" | tr -d ' '))"; else echo "com.zigmini.* jobs changed"; diff "$D/before" "$D/after"; fi
exit $code
