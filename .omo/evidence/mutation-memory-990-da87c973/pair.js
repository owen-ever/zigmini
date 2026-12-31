// Work da87c973: names, for every mutant that timed out in the committed evidence, the suites that make it today. Text only, runs no test code.
import fs from "node:fs";
import path from "node:path";

export function pair(root) {
	const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
	const list = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? list(path.join(dir, e.name)) : [path.join(dir, e.name)]);
	const suites = fs.readdirSync(`${root}/test/mutation`).filter((f) => f.endsWith(".test.ts"));
	const source = Object.fromEntries(suites.map((f) => [f, read(`${root}/test/mutation/${f}`)]));

	const ids = new Map();
	const visit = (o, name) => {
		if (Array.isArray(o)) return o.forEach((x) => visit(x, name));
		if (o === null || typeof o !== "object") return;
		const timedOut = o.verdict === "timeout" || (typeof o.killedBy === "string" && o.killedBy.startsWith("timeout:"));
		if (!timedOut) return Object.values(o).forEach((x) => visit(x, name));
		if (typeof o.id === "string") (ids.get(o.id) ?? ids.set(o.id, new Set()).get(o.id)).add(name);
	};
	for (const file of list(`${root}/.omo/evidence`)) {
		if (!/\.(json|txt|log|md|jsonl|ndjson)$/.test(file)) continue;
		const text = read(file);
		if (!/timeout: no verdict|"timeout"/.test(text)) continue;
		const name = path.basename(file).replace(/\.\w+$/, "").replace(/^\d{4}-\d\d-\d\dT[\d.]+Z-/, "").replace(/[-_]?seed[-_]?\d+.*/, "");
		try { visit(JSON.parse(text), name); continue; } catch { /* a text log: read its lines below */ }
		for (const line of text.split("\n")) {
			const json = /timeout/.test(line) ? /\{.*\}/.exec(line) : null;
			if (json) try { visit(JSON.parse(json[0]), name); } catch { /* not a mutant line */ }
		}
	}

	const templates = Object.fromEntries(suites.map((f) => [f, [...source[f].matchAll(/`([^`]*)seed\$\{[^`]*`/g)].map((m) => {
		const parts = m[1].replace(/^\$\{new Date[^}]*\}-?/, "").replace(/[-_]?$/, "").split(/\$\{[^}]*\}/);
		return parts.join("").length < 4 ? null : new RegExp(`^${parts.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
	}).filter(Boolean)]));
	const usesTool = suites.filter((f) => /\brunMutant\b|\brunGuardsInChild\b/.test(source[f]));

	const texts = new Map();
	const target = (file) => texts.get(file) ?? texts.set(file, read(`${root}/${file}`)).get(file);
	const literals = {};
	for (const f of usesTool) {
		const guards = [...source[f].matchAll(/["'](\.\.\/unit\/[^"']+)["']/g)].map((m) => read(path.join(root, "test/mutation", m[1])));
		const text = [source[f], ...guards].join("\n");
		literals[f] = { text, anchors: [...new Set([...text.matchAll(/anchor: *(?:"((?:[^"\\\n]|\\.)+)"|'((?:[^'\\\n]|\\.)+)'|`((?:[^`\\]|\\.)+)`)/g)].map((m) => (m[1] ?? m[2] ?? m[3]).replace(/\\(.)/g, "$1")))] };
	}
	const regionEnd = (text, start) => {
		let depth = 0;
		for (let i = start; i < text.length; i++) {
			if (text[i] === "{") depth++;
			else if (text[i] === "}" && --depth <= 0) return i;
		}
		return text.length;
	};

	const result = { suites: {}, gone: [], unpaired: [], ids: ids.size };
	for (const [id, names] of ids) {
		const [file, , , ...rest] = id.split("#");
		const code = rest.join("#").replace(/#copy\d+$/, "");
		const text = target(file);
		const at = [];
		for (let i = text.indexOf(code); code && i >= 0; i = text.indexOf(code, i + 1)) at.push(i);
		if (at.length === 0) { result.gone.push(id); continue; }
		const found = usesTool.filter((f) => templates[f].some((t) => [...names].some((n) => t.test(n))) && literals[f].text.includes(path.basename(file).replace(/\.patch$/, "")));
		if (found.length === 0) {
			for (const f of usesTool) {
				if (!literals[f].text.includes(file)) continue;
				if (literals[f].anchors.some((a) => { const s = text.indexOf(a); return s >= 0 && at.some((i) => i >= s - 200 && i <= regionEnd(text, s)); })) found.push(f);
			}
		}
		if (found.length === 0) result.unpaired.push(id);
		for (const f of found) (result.suites[f] ??= []).push(id);
	}
	return result;
}

if (import.meta.main) {
	const [root, out] = process.argv.slice(2);
	const started = Date.now();
	const { suites, gone, unpaired, ids } = pair(root);
	fs.writeFileSync(`${out}/suites.json`, JSON.stringify(suites, null, 1));
	fs.writeFileSync(`${out}/unpaired.json`, JSON.stringify({ gone, unpaired }, null, 1));
	console.log(`PAIR ids=${ids} gone=${gone.length} unpaired=${unpaired.length} suites=${Object.keys(suites).length} pairs=${Object.values(suites).flat().length} ms=${Date.now() - started}`);
	console.log(Object.entries(suites).sort((a, b) => b[1].length - a[1].length).map(([f, l]) => `${l.length}\t${f}`).join("\n"));
}
