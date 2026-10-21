import { posix } from "node:path";
import * as crypto from "node:crypto";
import * as os from "node:os";
const CORE = "@code-yeongyu/senpi/dist/core/";
const K = `${CORE}extensions/builtin/compaction/`;
/** Imports are lazy bindings. Shipped function bodies, including their internal calls, are not rewritten. */
export function evaluator(sources: ReadonlyMap<string, string>, boundaries: Readonly<Record<string, unknown>>) {
	const cache = new Map<string, Record<string, unknown>>();
	const missing = new Set<string>();
	const load = (path: string): Record<string, unknown> => {
		const cached = cache.get(path);
		if (cached) return cached;
		if (path === `${CORE}compaction/index.js`) return load(`${CORE}compaction/compaction.js`);
		if (path === "@earendil-works/pi-ai/utils/estimate") return load("@earendil-works/pi-ai/dist/utils/estimate.js");
		const original = sources.get(path);
		if (original === undefined) {
			missing.add(path);
			throw new Error(`fixture_module_missing:${path}`);
		}
		const bindings: Record<string, unknown> = path === `${K}openai-remote-timeout.js` && typeof boundaries.remoteClock === "object"
			? { ...boundaries.remoteClock }
			: path === "@earendil-works/pi-ai/dist/utils/retry.js" && typeof boundaries.retryClock === "object"
				? { ...boundaries.retryClock } : {};
		const reexports: { binding: string; name: string; path: string }[] = [];
		const bind = (names: string, from: string, exported: boolean) => {
			const target = from.startsWith(".") ? posix.normalize(posix.join(posix.dirname(path), from)) : from;
			const get = (name: string): unknown => {
				if (Object.hasOwn(boundaries, name)) return boundaries[name];
				if (target === "node:crypto" || target === "crypto") return Reflect.get(crypto, name);
				if (target === "node:os") return Reflect.get(os, name);
				if (target === "@earendil-works/pi-ai" && ["getContextProvenance", "copyContextProvenance"].includes(name)) return load("@earendil-works/pi-ai/dist/context-provenance.js")[name];
				if (target === "@earendil-works/pi-ai" && name === "convertResponsesMessages") return load("@earendil-works/pi-ai/dist/api/openai-responses-shared.js")[name];
				if (target === "@earendil-works/pi-ai" && name === "contentText") return load("@earendil-works/pi-ai/dist/utils/text.js")[name];
				if (target === "@earendil-works/pi-ai" && ["retryTransientCall", "retryAssistantCall", "isRetryableAssistantError", "isRetryableErrorMessage"].includes(name)) return load("@earendil-works/pi-ai/dist/utils/retry.js")[name];
				return load(target)[name];
			};
			if (names.startsWith("* as ")) {
				const local = names.slice(5).trim();
				Object.defineProperty(bindings, local, { get: () => Object.hasOwn(boundaries, local) ? boundaries[local] : load(target) });
			} else {
				for (const part of names.replace(/[{}]/g, "").split(",").map((s) => s.trim()).filter(Boolean)) {
					const [name, local = name] = part.split(/\s+as\s+/);
					if (!name || !local) throw new Error("fixture_import_invalid");
					Object.defineProperty(bindings, local, { configurable: true, get: () => get(name) });
					if (exported) reexports.push({ binding: local, name, path: target });
				}
			}
		};
		let body = original.replace(/^(import|export) (\{[^}]*\}|\* as \w+) from "([^"]+)";\n/gm, (_all, kind: string, names: string, from: string) => {
			bind(names.trim(), from, kind === "export");
			return "";
		});
		const names = [...body.matchAll(/^export (?:async )?(?:function|class|const|let) (\w+)/gm)].map((match) => match[1]).filter((name) => name !== undefined);
		if (body.includes("export default function")) names.push("compactionExtension");
		body = body.replace(/^export default function /gm, "function ").replace(/^export /gm, "");
		const scope = new Proxy(bindings, { has: (target, name) => Object.hasOwn(target, name) });
		const result: Record<string, unknown> = new Function("scope", `with(scope) { ${body}\nreturn {${names.join(",")}}; }`)(scope);
		cache.set(path, result);
		for (const entry of reexports) Object.defineProperty(result, entry.binding, { get: () => bindings[entry.binding] });
		return result;
	};
	return {
		check: () => { if (missing.size) throw new Error(`fixture_modules_missing:${[...missing].join(",")}`); },
		module: <T>(path: string): T => new Function("value", "return value;")(load(path)),
		methods: <T>(names: readonly string[], dependencies: object): T => {
			const source = sources.get(`${CORE}agent-session.js`);
			if (!source) throw new Error("fixture_agent_missing");
			const methods = names.map((name) => {
				const start = source.search(new RegExp(`^    (?:async )?${name}\\(`, "m"));
				const end = source.indexOf("\n    }\n", start);
				if (start < 0 || end < 0) throw new Error(`fixture_method_missing:${name}`);
				return source.slice(start, end + 7);
			});
			const helpers = source.slice(source.indexOf("function describeCompactionRejection"), source.indexOf("/** A turn cannot start:"));
			return new Function(...Object.keys(dependencies), `${helpers}\nreturn {${methods.join(",")}};`)(...Object.values(dependencies));
		},
	};
}
