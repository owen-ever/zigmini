import { deepStrictEqual, ok, strictEqual } from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as Publish from "../../scripts/release-publish.ts";
import type { PrivateSet } from "../../src/security/terms.ts";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";
import { writeBaselineAtomic } from "../../src/security/baseline.ts";

const VERSION = "9.9.9-beta.1";
const SECRET_USER = "qzprivuser";
const SET: PrivateSet = { hashes: new Set(), terms: [SECRET_USER] };
const TGZ = new TextEncoder().encode("tarball bytes for the guard");
const TGZ_SHA = createHash("sha256").update(TGZ).digest("hex");
const TGZ_SHA1 = createHash("sha1").update(TGZ).digest("hex");

function manifest(extra: Record<string, unknown> = {}): Record<string, unknown> {
	return { name: "zigmini", version: VERSION, _id: `zigmini@${VERSION}`, _nodeVersion: "24.0.0", _npmVersion: "11.0.0", dist: { shasum: TGZ_SHA1 }, ...extra };
}

function doc(version: Record<string, unknown> = manifest(), data: Uint8Array = TGZ, tag = VERSION): Record<string, unknown> {
	return { name: "zigmini", "dist-tags": { latest: tag }, versions: { [VERSION]: version }, _attachments: { [`zigmini-${VERSION}.tgz`]: { data: Buffer.from(data).toString("base64") } } };
}

function rules(problems: readonly Publish.Problem[]): string[] {
	return problems.map((p) => `${p.rule} ${p.where}`);
}

type Fake = { root: string; deps: Publish.Deps; calls: string[][]; outs: string[]; errs: string[]; captured: Record<string, unknown>[]; waitedMs: () => number };

/**
 * A fake release Mac. Its clock moves only when the script sleeps (bug 444). With `visibleAfterMs` the registry answers 404
 * until that much clock time has passed since the real publish; otherwise it answers `statuses` in order, then 404.
 * `fetchErrors` makes that many first registry reads throw, like a network error.
 */
function fake(options: { captured?: Record<string, unknown>; registry?: unknown; publishCode?: number; statuses?: number[]; packOk?: boolean; tamper?: boolean; noPrivateList?: boolean; untarStderr?: string; captureStderr?: string; noPack?: boolean; noTarball?: boolean; gate?: Publish.GateResult; visibleAfterMs?: number; fetchErrors?: number } = {}): Fake {
	const root = mkdtempSync(join(tmpdir(), "zgw-release-publish-guard-"));
	writeFileSync(join(root, "package.json"), JSON.stringify({ name: "zigmini", version: VERSION }));
	mkdirSync(join(root, "dist/release"), { recursive: true });
	if (!options.noTarball) writeFileSync(join(root, `dist/release/zigmini-${VERSION}.tgz`), options.tamper ? new TextEncoder().encode("changed") : TGZ);
	mkdirSync(join(root, `.omo/evidence/release/${VERSION}`), { recursive: true });
	if (!options.noPack) writeFileSync(join(root, `.omo/evidence/release/${VERSION}/pack.json`), JSON.stringify({ ok: options.packOk ?? true, version: VERSION, tarball: { file: `dist/release/zigmini-${VERSION}.tgz`, sha256: TGZ_SHA } }));
	const calls: string[][] = [];
	const outs: string[] = [];
	const errs: string[] = [];
	const captured: Record<string, unknown>[] = [];
	const statuses = [...(options.statuses ?? [200])];
	const start = Date.parse("2026-10-29T00:00:00Z");
	let clock = start;
	let publishedAt: number | null = null;
	let fetchErrors = options.fetchErrors ?? 0;
	const deps: Publish.Deps = {
		root,
		exec: (cmd, cwd, env) => {
			calls.push([...cmd, `cwd=${cwd.endsWith("/package") ? "package" : "root"}`, ...Object.keys(env ?? {}).map((k) => `env=${k.replace(/\d+/g, "N")}`)]);
			if (cmd[0] === "tar") return options.untarStderr === undefined ? { code: 0, stdout: "", stderr: "" } : { code: 2, stdout: "", stderr: options.untarStderr };
			if (cmd.includes("--registry") && cmd.includes("http://127.0.0.1:1/")) {
				if (options.captureStderr !== undefined) return { code: 1, stdout: "", stderr: options.captureStderr };
				if (options.captured !== undefined) captured.push(options.captured);
				return { code: 0, stdout: "", stderr: "" };
			}
			if (cmd[0] === "npm") publishedAt = clock;
			return { code: options.publishCode ?? 0, stdout: "", stderr: "npm error E403 forbidden" };
		},
		capture: () => ({ registry: "http://127.0.0.1:1/", documents: captured, stop: () => calls.push(["capture-stop"]) }),
		installGate: async (tarball) => {
			calls.push(["gate", tarball.endsWith(`/dist/release/zigmini-${VERSION}.tgz`) ? "checked-tarball" : tarball]);
			return options.gate ?? { ok: true, evidence: join(root, `.omo/evidence/release-gate/${VERSION}/g.json`), problems: [] };
		},
		fetchVersion: async () => {
			calls.push(["fetch"]);
			if (fetchErrors > 0) {
				fetchErrors--;
				throw new TypeError("fetch failed");
			}
			const status = options.visibleAfterMs === undefined ? statuses.shift() ?? 404
				: publishedAt !== null && clock - publishedAt >= options.visibleAfterMs ? 200 : 404;
			return { status, body: options.registry ?? manifest() };
		},
		sleep: async (ms) => {
			clock += ms;
		},
		privateSet: options.noPrivateList ? null : SET,
		registry: null,
		now: () => new Date(clock),
		out: (text) => outs.push(text),
		err: (text) => errs.push(text),
	};
	return { root, deps, calls, outs, errs, captured, waitedMs: () => clock - start };
}

export const GUARDS: readonly Guard<typeof Publish>[] = [
	// Bug 299: the registry read returns the parsed body for 200 only, and the status for every answer.
	{ name: "the default registry read parses a 200 body and keeps other statuses without a body", run: async (mod: typeof Publish) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-publish-registry-"));
		const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => new URL(req.url).pathname.endsWith("/9.9.9")
			? Response.json({ version: "9.9.9" }) : Response.json({ error: "not_found" }, { status: 404 }) });
		try {
			const deps = mod.defaultDeps(home, { HOME: home, ZIGMINI_HOME: home, ZGW_HOME: home, ZIGMINI_REGISTRY_URL: `http://127.0.0.1:${server.port}` });
			deepStrictEqual(await deps.fetchVersion("zigmini", "9.9.9"), { status: 200, body: { version: "9.9.9" } });
			deepStrictEqual(await deps.fetchVersion("zigmini", "9.9.8"), { status: 404, body: null });
		} finally {
			server.stop(true);
			rmSync(home, { recursive: true, force: true });
		}
	} },
	...(["baseline", "legacy", "both", "missing"] as const).map((source) => ({
		name: `publish preflight uses ${source} source without real npm calls`,
		run: async (mod: typeof Publish) => {
			// Given: a synthetic home, with no pack receipt to cross the preflight boundary.
			const root = mkdtempSync(join(tmpdir(), "zgw-publish-baseline-"));
			try {
				const home = join(root, "release-home");
				const gateway = join(home, "gateway");
				const legacy = join(home, ".zigmini-release/private-strings");
				writeFileSync(join(root, "package.json"), JSON.stringify({ version: VERSION }));
				if (source === "baseline" || source === "both") {
					strictEqual(writeBaselineAtomic(join(gateway, "secrets/security-baseline.json"), {
						schemaVersion: 1, baselineId: "release-guard", revision: 1, terms: ["zorblax-baseline"],
						home: "/home/" + "zorblax", user: "zorblax", allow: [],
						exportedAt: "2026-10-31T00:00:00Z", gatewayVersion: VERSION,
					}).ok, true);
				}
				if (source === "legacy" || source === "both") {
					mkdirSync(join(legacy, ".."), { recursive: true });
					writeFileSync(legacy, "zorblax-legacy\n");
				}
				const deps = mod.defaultDeps(root, { HOME: home, ZIGMINI_HOME: gateway });
				const errors: string[] = [];
				// When: run preflight; any external command is a test failure.
				const code = await mod.releasePublish({
					...deps, exec: () => { throw new Error("unexpected_external_command"); },
					out: () => {}, err: (text) => errors.push(text),
				}, { publish: false, otp: null, verifyPublished: false });
				// Then: selection preserves the preferred terms and emits exactly one legacy warning.
				strictEqual(code, 1);
				const warnings = errors.filter((line) => line.startsWith("release-publish: legacy_private_list:"));
				strictEqual(warnings.length, source === "legacy" ? 1 : 0);
				ok(warnings.every((line) => !line.includes("\n")));
				ok(errors.some((line) => line.startsWith(`release-publish: ${source === "missing" ? "private_list_missing:" : "pack_missing:"}`)));
				if (source === "missing") {
					strictEqual(deps.privateSet, null);
					ok(errors.some((line) => line.includes("~/.zigmini/secrets/security-baseline.json") && line.includes("~/.zigmini-release/private-strings")));
				} else {
					ok(deps.privateSet?.terms.includes(source === "legacy" ? "zorblax-legacy" : "zorblax-baseline"));
					if (source === "both") ok(!deps.privateSet?.terms.includes("zorblax-legacy"));
				}
			} finally { rmSync(root, { recursive: true, force: true }); }
		},
	})),
{
	name: "arguments-allow-check-only-or-publish-with-a-numeric-otp",
	run: ({ parseArgs }) => {
		deepStrictEqual(parseArgs([]), { publish: false, otp: null, verifyPublished: false });
		deepStrictEqual(parseArgs(["--publish"]), { publish: true, otp: null, verifyPublished: false });
		deepStrictEqual(parseArgs(["--publish", "--otp", "123456"]), { publish: true, otp: "123456", verifyPublished: false });
		// Bug 444: the after-publish check alone, never together with a publish or an OTP.
		deepStrictEqual(parseArgs(["--verify-published"]), { publish: false, otp: null, verifyPublished: true });
		ok(typeof parseArgs(["--verify-published", "--publish"]) === "string");
		ok(typeof parseArgs(["--publish", "--verify-published"]) === "string");
		ok(typeof parseArgs(["--verify-published", "--otp", "123456"]) === "string");
		ok(typeof parseArgs(["--otp", "123456"]) === "string");
		ok(typeof parseArgs(["--publish", "--otp", "12a456"]) === "string");
		ok(typeof parseArgs(["--publish", "--otp", "12345"]) === "string");
		ok(typeof parseArgs(["--publish", "--otp", "123456789"]) === "string");
		deepStrictEqual(parseArgs(["--publish", "--otp", "12345678"]), { publish: true, otp: "12345678", verifyPublished: false });
		ok(typeof parseArgs(["--publish", "--otp"]) === "string");
		ok(typeof parseArgs(["--dry"]) === "string");
		deepStrictEqual(parseArgs(["--engine", "--publish", "--otp", "123456"]), { publish: true, otp: "123456", verifyPublished: false, engine: true });
		deepStrictEqual(parseArgs(["--verify-published", "--engine"]), { publish: false, otp: null, verifyPublished: true, engine: true });
	},
}, {
	name: "a-clean-manifest-passes-and-each-location-field-is-reported-by-path",
	run: ({ manifestProblems, LOCATION_FIELDS }) => {
		deepStrictEqual(manifestProblems(manifest(), VERSION, SET), []);
		for (const field of LOCATION_FIELDS) deepStrictEqual(rules(manifestProblems(manifest({ [field]: "registry-side-value" }), VERSION, SET)), [`location_field $.${field}`]);
		deepStrictEqual(rules(manifestProblems(manifest(), "0.0.1", SET)), ["version_mismatch $.version"]);
		deepStrictEqual(rules(manifestProblems(null, VERSION, SET)), ["manifest_missing $"]);
		deepStrictEqual(rules(manifestProblems([manifest()], VERSION, SET)), ["manifest_missing $"]);
	},
}, {
	name: "home-paths-and-the-mac-user-name-anywhere-in-the-manifest-are-reported-without-values",
	run: ({ manifestProblems }) => {
		const nested = manifest({ scripts: { x: `cd /Users/${SECRET_USER}/x` }, files: ["a", `/home/${SECRET_USER}/b`], [SECRET_USER]: 1 });
		const found = rules(manifestProblems(nested, VERSION, SET));
		ok(found.includes("private-list $.scripts.x"), found.join(","));
		ok(found.includes("user-home-path $.scripts.x"), found.join(","));
		ok(found.includes("user-home-path $.files[1]"), found.join(","));
		ok(found.includes(`private-list $.${SECRET_USER}`), found.join(","));
		ok(!found.join(" ").includes(`/Users/${SECRET_USER}`));
	},
}, {
	name: "registry-account-fields-at-the-top-are-skipped-but-not-nested-copies",
	run: ({ manifestProblems, stringLeaves }) => {
		deepStrictEqual(manifestProblems(manifest({ _npmUser: { name: SECRET_USER }, maintainers: [{ name: SECRET_USER }] }), VERSION, SET), []);
		deepStrictEqual(rules(manifestProblems(manifest({ dist: { maintainers: SECRET_USER } }), VERSION, SET)), ["private-list $.dist.maintainers"]);
		deepStrictEqual(stringLeaves({ a: ["x", { b: "y" }] }), [{ path: "$.a", text: "a" }, { path: "$.a[0]", text: "x" }, { path: "$.a[1].b", text: "b" }, { path: "$.a[1].b", text: "y" }]);
		deepStrictEqual(stringLeaves(7), []);
	},
}, {
	name: "the-publish-document-must-tag-latest-and-upload-exactly-the-checked-tarball",
	run: ({ publishDocumentProblems }) => {
		deepStrictEqual(publishDocumentProblems(doc(), VERSION, TGZ_SHA, SET), []);
		deepStrictEqual(rules(publishDocumentProblems(doc(manifest(), new TextEncoder().encode("other")), VERSION, TGZ_SHA, SET)), ["attachment_mismatch $._attachments"]);
		deepStrictEqual(rules(publishDocumentProblems(doc(manifest(), TGZ, "0.0.1"), VERSION, TGZ_SHA, SET)), ["dist_tag_mismatch $.dist-tags.latest"]);
		deepStrictEqual(rules(publishDocumentProblems({ ...doc(), _attachments: {} }, VERSION, TGZ_SHA, SET)), ["attachment_missing $._attachments"]);
		deepStrictEqual(rules(publishDocumentProblems({ ...doc(), _attachments: { a: null } }, VERSION, TGZ_SHA, SET)), ["attachment_missing $._attachments"]);
		const both = { data: Buffer.from(TGZ).toString("base64") };
		deepStrictEqual(rules(publishDocumentProblems({ ...doc(), _attachments: { a: both, b: both } }, VERSION, TGZ_SHA, SET)), ["attachment_missing $._attachments"]);
		deepStrictEqual(rules(publishDocumentProblems(doc(manifest({ _resolved: "x" })), VERSION, TGZ_SHA, SET)), [`location_field $.versions.${VERSION}._resolved`]);
		deepStrictEqual(rules(publishDocumentProblems("x", VERSION, TGZ_SHA, SET)), ["publish_document_missing $"]);
	},
}, {
	name: "every-field-of-the-publish-document-is-scanned-except-the-attachment-bytes",
	run: ({ publishDocumentProblems }) => {
		const leaky = { ...doc(), description: `built in /Users/${SECRET_USER}/x`, _attachments: { [`${SECRET_USER}.tgz`]: { content_type: "application/octet-stream", data: Buffer.from(TGZ).toString("base64") } } };
		const found = rules(publishDocumentProblems(leaky, VERSION, TGZ_SHA, SET));
		ok(found.includes("user-home-path $.description"), found.join(","));
		ok(found.includes("private-list $.description"), found.join(","));
		ok(found.includes(`private-list $._attachments.${SECRET_USER}.tgz`), found.join(","));
		strictEqual(found.length, 3, found.join(","));
		const inData: PrivateSet = { hashes: new Set(), terms: [Buffer.from(TGZ).toString("base64").slice(0, 12).toLowerCase()] };
		deepStrictEqual(publishDocumentProblems(doc(), VERSION, TGZ_SHA, inData), []);
	},
}, {
	name: "a-missing-private-string-list-stops-before-any-npm-call",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(), noPrivateList: true });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			strictEqual(f.calls.length, 0);
			ok(f.errs[0]!.startsWith("release-publish: private_list_missing"), f.errs.join(" | "));
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "the-capture-registry-keeps-each-put-body-and-refuses-other-methods",
	run: async ({ startCapture }) => {
		const capture = startCapture();
		try {
			ok(/^http:\/\/127\.0\.0\.1:\d+\/$/.test(capture.registry));
			strictEqual((await fetch(`${capture.registry}zigmini`)).status, 404);
			const put = await fetch(`${capture.registry}zigmini`, { method: "PUT", body: JSON.stringify({ a: 1 }), headers: { "content-type": "application/json" } });
			strictEqual(put.status, 201);
			deepStrictEqual(capture.documents, [{ a: 1 }]);
		} finally {
			capture.stop();
		}
	},
}, {
	name: "a-child-process-gets-its-put-answered-by-the-in-process-capture-registry",
	run: async ({ startCapture, defaultExec }) => {
		const capture = startCapture();
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			const script = `const r = await fetch(${JSON.stringify(`${capture.registry}zigmini`)}, { method: "PUT", body: JSON.stringify({ b: process.env.ZGW_GUARD_VALUE }) }); console.log(r.status);`;
			const run = await Promise.race([
				defaultExec([process.execPath, "-e", script], tmpdir(), { ZGW_GUARD_VALUE: "2" }),
				new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), 10_000); }),
			]);
			ok(run !== null, "defaultExec blocked the capture registry");
			deepStrictEqual([run.code, run.stdout.trim()], [0, "201"]);
			deepStrictEqual(capture.documents, [{ b: "2" }]);
		} finally {
			clearTimeout(timer);
			capture.stop();
		}
	},
}, {
	name: "check-only-captures-from-the-extracted-package-and-never-publishes",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc() });
		try {
			strictEqual(await releasePublish(f.deps, { publish: false, otp: null, verifyPublished: false }), 0);
			deepStrictEqual(f.errs, []);
			ok(!f.calls.some((c) => c[0] === "gate"), "a check-only run never starts the install gate");
			const npm = f.calls.filter((c) => c[0] === "npm");
			strictEqual(npm.length, 1);
			ok(npm[0]!.includes("--ignore-scripts") && npm[0]!.includes("cwd=package") && npm[0]!.some((c) => c === "env=npm_config_//N.N.N.N:N/:_authToken"));
			ok(!npm[0]!.some((c) => c.endsWith(".tgz")));
			ok(f.calls.some((c) => c[0] === "capture-stop"));
			ok(f.outs.at(-1)!.includes("--publish --otp"));
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual(evidence.capture, { problems: [] });
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "a-captured-location-field-stops-before-the-real-publish",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(manifest({ _resolved: "file:x.tgz" })) });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: "123456", verifyPublished: false }), 1);
			strictEqual(f.calls.filter((c) => c[0] === "npm").length, 1);
			deepStrictEqual(f.errs, [`release-publish: location_field $.versions.${VERSION}._resolved`]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "a-changed-tarball-a-failed-pack-or-no-capture-stops-without-any-npm-call",
	run: async ({ releasePublish }) => {
		for (const [options, code] of [[{ tamper: true, captured: doc() }, "tarball_changed"], [{ packOk: false, captured: doc() }, "pack_not_ok"]] as const) {
			const f = fake(options);
			try {
				strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 1);
				strictEqual(f.calls.filter((c) => c[0] === "npm").length, 0);
				ok(f.errs[0]!.startsWith(`release-publish: ${code}`), f.errs.join(" | "));
			} finally {
				rmSync(f.root, { recursive: true, force: true });
			}
		}
		for (const [options, code] of [[{ noPack: true }, "pack_missing"], [{ noTarball: true }, "tarball_missing"]] as const) {
			const f = fake({ captured: doc(), ...options });
			try {
				strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 1);
				strictEqual(f.calls.length, 0);
				ok(f.errs[0]!.startsWith(`release-publish: ${code}`), f.errs.join(" | "));
			} finally {
				rmSync(f.root, { recursive: true, force: true });
			}
		}
		const refused = fake({ captureStderr: "npm error first\nnpm error code E500\nnpm error last line" });
		try {
			strictEqual(await releasePublish(refused.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			deepStrictEqual(refused.errs, ["release-publish: capture_publish_failed: npm error last line"]);
		} finally {
			rmSync(refused.root, { recursive: true, force: true });
		}
		const broken = fake({ captured: doc(), untarStderr: "tar: first line\ntar: second line" });
		try {
			strictEqual(await releasePublish(broken.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			deepStrictEqual(broken.errs, ["release-publish: untar_failed: tar: first line"]);
			strictEqual(broken.calls.filter((c) => c[0] === "npm").length, 0);
		} finally {
			rmSync(broken.root, { recursive: true, force: true });
		}
		const none = fake({});
		try {
			strictEqual(await releasePublish(none.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			ok(none.errs[0]!.startsWith("release-publish: capture_publish_failed"));
			strictEqual(none.calls.filter((c) => c[0] === "npm").length, 1);
		} finally {
			rmSync(none.root, { recursive: true, force: true });
		}
	},
}, {
	// Improvement 393: the install and update check of the same tarball runs after the metadata capture and before npm publish.
	name: "publish-runs-the-install-gate-on-the-checked-tarball-between-the-capture-and-the-real-publish",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc() });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 0);
			const order = f.calls.filter((c) => c[0] === "npm" || c[0] === "gate").map((c) => c[0] === "gate" ? c.join(":") : c.includes("http://127.0.0.1:1/") ? "npm-capture" : "npm-publish");
			deepStrictEqual(order, ["npm-capture", "gate:checked-tarball", "npm-publish"]);
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual(evidence.installGate, { ok: true, evidence: `.omo/evidence/release-gate/${VERSION}/g.json`, problems: [] });
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	// Improvement 393: a failed install or update check stops the release; npm publish never runs.
	name: "a-failed-install-gate-stops-before-npm-publish-and-records-why",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(), gate: { ok: false, evidence: "/tmp/zgw-gate/x.json", problems: ["update update-to-candidate: rolledBack"] } });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			strictEqual(f.calls.filter((c) => c[0] === "npm").length, 1);
			ok(f.errs[0]!.startsWith("release-publish: install_gate_failed"), f.errs.join(" | "));
			deepStrictEqual(f.errs.slice(1), ["release-publish: update update-to-candidate: rolledBack"]);
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual([evidence.installGate.ok, evidence.installGate.problems, evidence.published], [false, ["update update-to-candidate: rolledBack"], undefined]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "the-engine-package-is-published-by-its-own-record-without-the-install-gate-of-the-gateway",
	run: async ({ releasePublish }) => {
		const NAME = "zigmini-engine", OWN = "9.9.9-zgw.2", stated = { ...manifest(), name: NAME, version: OWN };
		const document = { ...doc(), name: NAME, "dist-tags": { latest: OWN }, versions: { [OWN]: stated } };
		const f = fake({ captured: document, registry: stated });
		const names: string[] = [], read = f.deps.fetchVersion, deps: Publish.Deps = { ...f.deps, fetchVersion: (name, version) => { names.push(`${name}@${version}`); return read(name, version); } };
		const evidence = join(f.root, `.omo/evidence/release/${NAME}-${OWN}`), pin = (artifact: object) => writeFileSync(join(f.root, "host/omo-check/patches/omo-9.9.9-gateway-port.manifest.json"),
			JSON.stringify({ revision: 2, upstream: { omo: "9.9.9", senpi: "2026.1.1-1" }, ...artifact }));
		try {
			for (const folder of ["src/engine", "host/omo-check/patches"]) mkdirSync(join(f.root, folder), { recursive: true });
			writeFileSync(join(f.root, "src/engine/compat.json"), JSON.stringify({ omo: "9.9.9" }));
			pin({});
			strictEqual(await releasePublish(deps, { publish: false, otp: null, verifyPublished: false, engine: true }), 1);
			ok(f.errs.at(-1)!.startsWith("release-publish: engine_not_built_by_zigmini"));
			pin({ artifact: { sha256: "a".repeat(64), size: 1, urls: [], packages: {} } });
			strictEqual(await releasePublish(deps, { publish: false, otp: null, verifyPublished: false, engine: true }), 1);
			ok(f.errs.at(-1)!.includes(`pack_missing: .omo/evidence/release/${NAME}-${OWN}/pack.json (bun scripts/engine-pack.ts`));
			deepStrictEqual(f.calls, []);
			mkdirSync(evidence, { recursive: true });
			writeFileSync(join(f.root, `dist/release/${NAME}-${OWN}.tgz`), TGZ);
			writeFileSync(join(evidence, "pack.json"), JSON.stringify({ ok: true, version: OWN, tarball: { sha256: TGZ_SHA } }));
			strictEqual(await releasePublish(deps, { publish: false, otp: null, verifyPublished: false, engine: true }), 0);
			strictEqual(f.outs.at(-1), "발행: bun scripts/release-publish.ts --engine --publish --otp <코드>");
			strictEqual(await releasePublish(deps, { publish: true, otp: "654321", verifyPublished: false, engine: true }), 0);
			deepStrictEqual([f.calls.filter((call) => call[0] === "gate"), names, f.outs.at(-1)], [[], [`${NAME}@${OWN}`], `release-publish: ${NAME}@${OWN} 발행, 레지스트리 메타데이터 검사 통과`]);
			const { package: name, version, published } = JSON.parse(readFileSync(join(evidence, "publish.json"), "utf8"));
			deepStrictEqual([name, version, published, existsSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`))], [NAME, OWN, true, false]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "publish-runs-in-the-package-directory-with-the-otp-then-checks-the-registry-after-retries",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(), statuses: [404, 404, 200] });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: "654321", verifyPublished: false }), 0);
			const real = f.calls.filter((c) => c[0] === "npm")[1]!;
			ok(real.includes("cwd=package") && !real.includes("--registry"));
			deepStrictEqual(real.slice(real.indexOf("--otp"), real.indexOf("--otp") + 2), ["--otp", "654321"]);
			deepStrictEqual(f.errs, []);
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual([evidence.published, evidence.registry], [true, { state: "checked", tries: 3, problems: [] }]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	name: "registry-metadata-with-a-path-a-wrong-shasum-or-no-answer-fails-after-publish",
	run: async ({ releasePublish }) => {
		const cases: [Record<string, unknown>, string][] = [
			[{ captured: doc(), registry: manifest({ _resolved: `/Users/${SECRET_USER}/z.tgz` }) }, "location_field $._resolved"],
			[{ captured: doc(), registry: manifest({ dist: { shasum: "0".repeat(40) } }) }, "registry_shasum_mismatch $.dist.shasum"],
			[{ captured: doc(), registry: { name: "zigmini", version: VERSION } }, "registry_shasum_mismatch $.dist.shasum"],
		];
		for (const [options, expected] of cases) {
			const f = fake(options);
			try {
				strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 1);
				ok(f.errs[0]!.includes("발행은 끝났습니다"));
				ok(f.errs.includes(`release-publish: ${expected}`), f.errs.join(" | "));
			} finally {
				rmSync(f.root, { recursive: true, force: true });
			}
		}
		const failed = fake({ captured: doc(), publishCode: 1 });
		try {
			strictEqual(await releasePublish(failed.deps, { publish: true, otp: null, verifyPublished: false }), 1);
			deepStrictEqual(failed.errs, ["release-publish: npm_publish_failed: npm error E403 forbidden"]);
			strictEqual(failed.calls.filter((c) => c[0] === "fetch").length, 0);
		} finally {
			rmSync(failed.root, { recursive: true, force: true });
		}
	},
}, {
	// Bug 444 (1.2.1-beta): npm accepted the publish (PUT 202) and the registry showed the version about 13.5 minutes later.
	name: "bug 444: a publish the registry shows 13.5 minutes later passes the after-publish check",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(), visibleAfterMs: 13.5 * 60_000 });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 0, f.errs.join(" | "));
			deepStrictEqual(f.errs, []);
			strictEqual(f.calls.filter((c) => c[0] === "npm").length, 2);
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual([evidence.published, evidence.registry.state, evidence.registry.problems], [true, "checked", []]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	// Bug 444: a version that is still missing after the whole wait is "published, check pending" (exit 3), not a failed publish.
	name: "bug 444: a version still missing after the wait ends with exit 3 and says not to publish again",
	run: async ({ releasePublish, REGISTRY_TRIES, REGISTRY_INTERVAL_MS }) => {
		const f = fake({ captured: doc(), statuses: [] });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 3);
			strictEqual(f.calls.filter((c) => c[0] === "npm").length, 2);
			strictEqual(f.calls.filter((c) => c[0] === "fetch").length, REGISTRY_TRIES);
			// It waits between reads and ends right after the last read; the first line says the publish is done and how long it waited.
			strictEqual(f.waitedMs(), (REGISTRY_TRIES - 1) * REGISTRY_INTERVAL_MS);
			ok(f.waitedMs() > 13.5 * 60_000, `waited ${f.waitedMs()} ms`);
			ok(f.errs[0]!.includes("발행은 끝났습니다") && f.errs[0]!.includes(`약 ${Math.round(f.waitedMs() / 60_000)}분`), f.errs.join(" | "));
			ok(f.errs.includes("release-publish: registry_pending $"), f.errs.join(" | "));
			ok(!f.errs.some((line) => line.includes("registry_unavailable")), f.errs.join(" | "));
			ok(f.errs.some((line) => line.includes("다시 발행하지 마세요") && line.includes("bun scripts/release-publish.ts --verify-published")), f.errs.join(" | "));
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual([evidence.published, evidence.registry], [true, { state: "pending", tries: REGISTRY_TRIES, waitedMs: f.waitedMs(), lastStatus: 404, problems: [] }]);
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
	},
}, {
	// Bug 444: a failed registry read after a successful publish is "not visible yet", not the end of the command.
	name: "bug 444: a registry read that throws after the publish keeps waiting",
	run: async ({ releasePublish }) => {
		const f = fake({ captured: doc(), fetchErrors: 2, statuses: [200] });
		try {
			strictEqual(await releasePublish(f.deps, { publish: true, otp: null, verifyPublished: false }), 0, f.errs.join(" | "));
			strictEqual(f.calls.filter((c) => c[0] === "fetch").length, 3);
			const evidence = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			deepStrictEqual(evidence.registry, { state: "checked", tries: 3, problems: [] });
		} finally {
			rmSync(f.root, { recursive: true, force: true });
		}
		const lost = fake({ captured: doc(), fetchErrors: 1000 });
		try {
			strictEqual(await releasePublish(lost.deps, { publish: true, otp: null, verifyPublished: false }), 3);
			const evidence = JSON.parse(readFileSync(join(lost.root, `.omo/evidence/release/${VERSION}/publish.json`), "utf8"));
			strictEqual(evidence.registry.lastStatus, "fetch_error");
		} finally {
			rmSync(lost.root, { recursive: true, force: true });
		}
	},
}, {
	// Bug 444: --verify-published finishes the after-publish check later without npm, the install gate or a new publish.
	name: "bug 444: --verify-published checks the registry only and keeps the publish record",
	run: async ({ releasePublish }) => {
		const cases: [Parameters<typeof fake>[0], number, string | null][] = [
			[{ statuses: [404, 200] }, 0, null],
			[{ statuses: [200], registry: manifest({ _resolved: "file:x.tgz" }) }, 1, "location_field $._resolved"],
			[{ statuses: [] }, 3, "registry_pending $"],
		];
		for (const [options, code, expected] of cases) {
			const f = fake(options);
			const record = join(f.root, `.omo/evidence/release/${VERSION}/publish.json`);
			writeFileSync(record, "{\"published\":true}\n");
			try {
				strictEqual(await releasePublish(f.deps, { publish: false, otp: null, verifyPublished: true }), code, f.errs.join(" | "));
				ok(f.calls.every((c) => c[0] === "fetch"), JSON.stringify(f.calls));
				if (expected !== null) ok(f.errs.includes(`release-publish: ${expected}`), f.errs.join(" | "));
				else deepStrictEqual(f.errs, []);
				// A check-only run never claims that it published.
				ok(![...f.errs, ...f.outs].some((line) => line.includes("발행은 끝났습니다") || line.includes("발행, ")), [...f.errs, ...f.outs].join(" | "));
				if (code === 1) strictEqual(f.errs[0], "release-publish: 레지스트리 메타데이터 검사가 실패했습니다");
				if (code === 0) ok(f.outs.at(-1)!.endsWith("레지스트리 메타데이터 검사 통과"), f.outs.join(" | "));
				strictEqual(readFileSync(record, "utf8"), "{\"published\":true}\n");
				const verify = JSON.parse(readFileSync(join(f.root, `.omo/evidence/release/${VERSION}/verify.json`), "utf8"));
				strictEqual(verify.registry.state, code === 3 ? "pending" : "checked");
			} finally {
				rmSync(f.root, { recursive: true, force: true });
			}
		}
		const changed = fake({ tamper: true });
		try {
			strictEqual(await releasePublish(changed.deps, { publish: false, otp: null, verifyPublished: true }), 1);
			strictEqual(changed.calls.length, 0);
			ok(changed.errs[0]!.startsWith("release-publish: tarball_changed"), changed.errs.join(" | "));
		} finally {
			rmSync(changed.root, { recursive: true, force: true });
		}
	},
}];

export const MUTATION_REGIONS: readonly MutationRegion[] = [
	{ file: "scripts/release-publish.ts", anchor: "export function parseArgs(" },
	{ file: "scripts/release-publish.ts", anchor: "export function stringLeaves(", lines: 12 },
	{ file: "scripts/release-publish.ts", anchor: "export function manifestProblems(", lines: 10 },
	{ file: "scripts/release-publish.ts", anchor: "export function publishDocumentProblems(", lines: 19 },
	{ file: "scripts/release-publish.ts", anchor: "export async function checkRegistry(" },
	{ file: "scripts/release-publish.ts", anchor: "function subjectOf(" },
	{ file: "scripts/release-publish.ts", anchor: "export async function releasePublish(" },
	{ file: "scripts/release-publish.ts", anchor: "export async function defaultExec(", lines: 5 },
	{ file: "scripts/release-publish.ts", anchor: "export function defaultDeps(" },
];

export const load = async (_src: string, root: string): Promise<typeof Publish> =>
	await import(join(root, "scripts/release-publish.ts"));

// The real gate writes its receipt beside its own module. Both test runners supply an isolated module tree.
export const INSTALL_GUARDS: readonly Guard<typeof Publish>[] = [{
	name: "the default install gate returns its refusal and receipt for a missing candidate",
	run: async (mod) => {
		const home = mkdtempSync(join(tmpdir(), "zgw-gate-missing-"));
		try {
			const result = await mod.defaultDeps(home, { HOME: home, ZIGMINI_HOME: home }).installGate(join(home, "absent.tgz"));
			strictEqual(result.ok, false);
			ok(result.problems.some(p => p.startsWith("candidate_unreadable:") && p.includes("absent.tgz")));
			const receipt = JSON.parse(readFileSync(result.evidence, "utf8"));
			deepStrictEqual([receipt.ok, receipt.problems], [false, result.problems]);
		} finally { rmSync(home, { recursive: true, force: true }); }
	},
}];
