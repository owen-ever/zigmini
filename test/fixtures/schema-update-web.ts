import { cpSync, mkdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { within } from "../contract/harness.ts";
import type { SchemaUpdateContext } from "./schema-update-handoff.ts";

const digest = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

/** Keep the real updated gateway alive for browser QA against a deliberately incompatible local package. */
export async function inspectIncompatibleUpdate(context: SchemaUpdateContext, controlFile: string): Promise<void> {
	const targetVersion = "99.0.0-qa.schema7";
	const target = join(context.root, "incompatible-package");
	cpSync(context.packageRoot, target, { recursive: true });
	const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
	pkg.version = targetVersion;
	writeFileSync(join(target, "package.json"), `${JSON.stringify(pkg, null, 2)}\n`);
	writeFileSync(join(target, "src/engine/compat.json"), `${JSON.stringify({
		omo: "5.1.35", senpi: "2026.10.16", threadSchema: 7,
	})}\n`);
	const tarball = join(context.root, "incompatible.tgz");
	const run = async (args: string[], cwd = context.root) => {
		const proc = Bun.spawn(args, { cwd, env: context.env, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
		const [code, stdout, stderr] = await within(Promise.all([
			proc.exited, new Response(proc.stdout).text(), new Response(proc.stderr).text(),
		]), "web fixture command", 60_000);
		if (code !== 0) throw new Error(`schema_web_command_failed:${code}:${stdout}${stderr}`);
	};
	await run([process.execPath, "pm", "pack", "--filename", tarball, "--ignore-scripts", "--quiet"], target);
	const registry = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch: () => Response.json({ name: "zigmini", "dist-tags": { latest: targetVersion },
			versions: { [targetVersion]: { version: targetVersion } } }),
	});
	const finished = Promise.withResolvers<void>();
	const token = crypto.randomUUID();
	const control = Bun.serve({
		hostname: "127.0.0.1", port: 0,
		fetch(request) {
			if (request.method !== "POST" || request.headers.get("authorization") !== `Bearer ${token}`) {
				return new Response("", { status: 403 });
			}
			finished.resolve();
			return Response.json({ ok: true });
		},
	});
	let wroteControl = false;
	try {
		const prefix = context.env.ZIGMINI_LAUNCHD_PREFIX;
		if (!prefix) throw new Error("schema_web_prefix_missing");
		const label = `${prefix}.gateway`;
		const domain = `gui/${userInfo().uid}`;
		const plist = join(context.env.HOME, "Library/LaunchAgents", `${label}.plist`);
		await run(["/usr/bin/plutil", "-replace", "EnvironmentVariables.ZIGMINI_REGISTRY_URL", "-string", `http://127.0.0.1:${registry.port}`, plist]);
		await run(["/usr/bin/plutil", "-replace", "EnvironmentVariables.ZIGMINI_UPDATE_SOURCE", "-string", tarball, plist]);
		const stopped = await context.services.command(["bootout", `${domain}/${label}`]);
		if (stopped.code !== 0) throw new Error("schema_web_gateway_stop_failed");
		const start = context.output().length;
		const ready = context.services.waitFor(() => context.output().slice(start).includes("zigmini-gateway listening"), "schema web gateway", 30_000);
		const [booted] = await Promise.all([context.services.command(["bootstrap", domain, plist]), ready]);
		if (booted.code !== 0) throw new Error("schema_web_gateway_start_failed");
		const packageFile = join(context.packageRoot, "package.json");
		const currentLink = join(context.home, "omo/current");
		const before = { packageSha256: digest(readFileSync(packageFile)), engine: readlinkSync(currentLink) };
		const response = await fetch(`${context.webUrl}/api/update`, {
			method: "POST", headers: { "content-type": "application/json" },
			body: JSON.stringify({ version: targetVersion, force: true, confirmSchema: true }),
			signal: AbortSignal.timeout(30_000),
		});
		const body: unknown = await response.json();
		if (response.status !== 409 || typeof body !== "object" || body === null ||
			!("code" in body) || body.code !== "schema_incompatible") throw new Error("schema_web_refusal_missing");
		const refused = { status: response.status, body, before };
		writeFileSync(controlFile, `${JSON.stringify({
			webUrl: context.webUrl, controlUrl: `http://127.0.0.1:${control.port}`, token, targetVersion, refused,
		})}\n`, { flag: "wx", mode: 0o600 });
		wroteControl = true;
		console.log(`SCHEMA_QA_WEB_ERROR ${context.webUrl}`);
		await within(finished.promise, "browser schema refusal proof", 600_000);
		const after = { packageSha256: digest(readFileSync(packageFile)), engine: readlinkSync(currentLink) };
		if (JSON.stringify(after) !== JSON.stringify(before)) throw new Error("schema_web_refusal_mutated_install");
		const evidence = process.env.ZGW_SCHEMA_QA_WEB_EVIDENCE;
		if (evidence) {
			mkdirSync(evidence, { recursive: true });
			writeFileSync(join(evidence, "incompatible-update.json"), `${JSON.stringify({ ...refused, after, unchanged: true }, null, 2)}\n`);
		}
	} finally {
		if (wroteControl) rmSync(controlFile, { force: true });
		await control.stop();
		await registry.stop(true);
	}
}
