// Test packages for the Windows check of bug 970. Only the supervisor's files ask src/cli/launchd.ts for a new name, as in the real failure.
import { appendFileSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
const [work, scratch] = process.argv.slice(2);
const out = scratch + "/packages6";
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const LATE = ["src/supervisor/commands.ts", "src/supervisor/services.ts", "src/supervisor/main.ts"];
for (const [name, version, code, newName, broken] of [["p6", "9.70.5-beta", "fixed", "nameOfVersionE", false]] as const) {
	const tree = scratch + "/tree-" + name;
	rmSync(tree, { recursive: true, force: true }); mkdirSync(tree);
	const base = Bun.spawnSync(["sh", "-c", 'git -C "$0" archive 20466b7ac bin src web host assets docs/manual.md docs/manual.ko.md LICENSE NOTICE THIRD_PARTY_NOTICES.md README.md README.ko.md package.json | tar -x -C "$1"', work, tree]);
	if (base.exitCode !== 0) throw new Error(base.stderr.toString());
	if (code === "fixed") { rmSync(tree + "/src", { recursive: true }); cpSync(work + "/src", tree + "/src", { recursive: true }); }
	const pkg = JSON.parse(readFileSync(tree + "/package.json", "utf8"));
	writeFileSync(tree + "/package.json", JSON.stringify({ ...pkg, version }, null, 2));
	if (newName !== null) {
		appendFileSync(tree + "/src/cli/launchd.ts", "\nexport function " + newName + "(): void {}\n");
		for (const file of LATE) appendFileSync(tree + "/" + file, "\nimport { " + newName + " } from \"../cli/launchd.ts\";\nexport const useOfTheNewName = () => " + newName + "();\n");
	}
	if (broken) writeFileSync(tree + "/src/main.ts", 'throw new Error("bug 970 check: this gateway does not start on purpose");\n');
	const sup = tree + "/src/supervisor/main.ts"; const text = readFileSync(sup, "utf8"); if (text.split("if (import.meta.main) void main(").length !== 2) throw new Error("anchor"); writeFileSync(sup, text.replace("if (import.meta.main) void main(", 'if (import.meta.main) throw new Error("bug 970 check: this supervisor does not start on purpose"); else if (false) void main('));
	const pack = Bun.spawnSync([process.execPath, "pm", "pack", "--filename", out + "/" + name + ".tgz", "--ignore-scripts", "--quiet"], { cwd: tree });
	if (pack.exitCode !== 0) throw new Error(name + ": " + pack.stderr.toString());
	const bytes = readFileSync(out + "/" + name + ".tgz");
	console.log(name, version, code, newName, broken ? "broken gateway" : "", bytes.length, new Bun.CryptoHasher("sha256").update(bytes).digest("hex").slice(0, 16));
	rmSync(tree, { recursive: true });
}
