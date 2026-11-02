import { lstatSync, mkdirSync, readdirSync, renameSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** Move only unclaimed legacy entries; keep collisions and all file bytes intact. */
export function migrateLegacyAgentFiles(root: string): void {
	const legacy = join(dirname(root), "personas");
	if (!readdirSync(dirname(root)).includes("personas")) return;
	if (!lstatSync(legacy).isDirectory()) {
		console.warn("agent_legacy_files_skipped", { count: 1 });
		return;
	}
	let collisions = 0;
	const move = (source: string, target: string): void => {
		if (readdirSync(dirname(target)).includes(basename(target))) {
			collisions++;
			return;
		}
		renameSync(source, target);
		if (lstatSync(target).isDirectory()) {
			const names = readdirSync(target);
			if (names.includes("persona.md")) {
				if (names.includes("agent.md")) collisions++;
				else renameSync(join(target, "persona.md"), join(target, "agent.md"));
			}
		}
	};
	for (const entry of readdirSync(legacy, { withFileTypes: true })) {
		const source = join(legacy, entry.name);
		const target = join(root, entry.name);
		if ((entry.name === ".history" || entry.name === ".trash") && entry.isDirectory()) {
			if (readdirSync(root).includes(entry.name) && !lstatSync(target).isDirectory()) {
				collisions++;
				continue;
			}
			mkdirSync(target, { recursive: true });
			for (const child of readdirSync(source, { withFileTypes: true })) {
				if (child.isSymbolicLink()) { collisions++; continue; }
				move(join(source, child.name), join(target, child.name));
			}
		} else if ((entry.name === "defaults.md" && entry.isFile())
			|| (/^[a-f0-9]{8}$/.test(entry.name) && entry.isDirectory())) {
			move(source, target);
		} else collisions++;
	}
	if (collisions > 0) console.warn("agent_legacy_files_collisions", { count: collisions });
}
