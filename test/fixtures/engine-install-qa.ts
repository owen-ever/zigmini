import { strictEqual, rejects } from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, readFileSync, readlinkSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { acceptEngineLicense, buildPatched, candidateExecutable, installEngine, manifestOf, OMO_LICENSE_SHA256, readEngineLicense, verifyHashes } from "../../src/engine/install.ts";

const home = process.argv[2]!;
const version = "5.1.30";
const fresh = join(home, "fresh");
const candidate = join(fresh, "omo", `${version}-zgw`);
const manifest = manifestOf(version)!;
const target = await installEngine({ home: fresh, acceptLicense: true, smoke: { port: 18162 } });
verifyHashes(join(fresh, "omo", version), manifest, "originalSha256");
verifyHashes(candidate, manifest, "patchedSha256");
const notice = readFileSync(join(candidate, "ZIGMINI-MODIFIED.md"), "utf8");
strictEqual(notice.split("\n").filter((line) => line.startsWith("- node_modules/")).length, 30);
const license = readFileSync(join(candidate, "node_modules/omo-ai/plugin/LICENSE"), "utf8");
strictEqual(notice.endsWith(license), true);
strictEqual(notice.split("## Sustainable Use License 1.0\n\n")[1]?.split("\n## MIT License, bundled Senpi components\n\n")[0], readEngineLicense());
const executable = candidateExecutable(candidate);
strictEqual(readlinkSync(join(fresh, "omo/current")), target);
console.log(JSON.stringify({ scenario: "happy", registry: "https://registry.npmjs.org", target, originalHashes: 30, patchedHashes: 30, licenseCopiedExactly: true, licenseSha256: OMO_LICENSE_SHA256, executable, modifiedFiles: 30, smoke: ["OmoClient handshake", "open_session", "extension tool registration", "close_session"], current: target }));

const failure = join(home, "failure/omo");
mkdirSync(failure, { recursive: true });
cpSync(join(fresh, "omo", version), join(failure, version), { recursive: true });
const changed = join(failure, version, manifest.files[0]!.path);
const bytes = readFileSync(changed);
bytes[0] = bytes[0]! ^ 1;
writeFileSync(changed, bytes);
let message = "";
try { buildPatched(version, failure); } catch (error) { message = (error as Error).message; }
strictEqual(message.includes(manifest.files[0]!.path), true);
strictEqual(existsSync(join(failure, `${version}-zgw`)), false);
strictEqual(readdirSync(failure).some((name) => name.startsWith(".")), false);
console.log(JSON.stringify({ scenario: "tampered-stock", modifiedBytes: 1, error: message, candidateCreated: false, partialCreated: false }));

const receipt = join(fresh, "omo/LICENSE-ACCEPTED.json");
const accepted = readFileSync(receipt, "utf8");
await acceptEngineLicense(fresh, candidate, { engineOnly: true });
strictEqual(readFileSync(receipt, "utf8"), accepted);
writeFileSync(receipt, JSON.stringify({ ...JSON.parse(accepted), sha256: "0".repeat(64) }));
await rejects(acceptEngineLicense(fresh, candidate, { engineOnly: true, acceptLicense: true }));
writeFileSync(receipt, accepted);
console.log(JSON.stringify({ scenario: "engine-only", identicalLicenseReused: true, changedLicenseRefused: true }));

rmSync(receipt);
rmSync(join(fresh, "omo/current"));
for (let round = 1; round <= 2; round++) {
	const source = `import {installEngine} from ${JSON.stringify(new URL("../../src/engine/install.ts", import.meta.url).pathname)};
await installEngine({home:${JSON.stringify(fresh)},confirmLicense:async()=>{console.log("LICENSE_PROMPT"); await Bun.stdin.text(); return false;}});`;
	const child = Bun.spawn([process.execPath, "-e", source], { env: process.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" });
	const ready = Promise.withResolvers<void>();
	const output = (async () => { for await (const chunk of child.stdout) if (new TextDecoder().decode(chunk).includes("LICENSE_PROMPT")) ready.resolve(); })();
	const errors = new Response(child.stderr).text();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await Promise.race([ready.promise, child.exited.then(() => { throw new Error("interruption_target_exited"); }), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("interruption_target_timeout")), 10_000); })]);
	} finally {
		clearTimeout(timer);
		if (child.exitCode === null) child.kill("SIGTERM");
		await child.exited;
		await output;
		await errors;
	}
	strictEqual(existsSync(receipt), false);
	strictEqual(existsSync(join(fresh, "omo/current")), false);
	console.log(JSON.stringify({ scenario: "cancel-before-license", round, candidateReusable: true, consentRecorded: false, currentCreated: false }));
}
await installEngine({ home: fresh, acceptLicense: true, smoke: { port: 18162 } });
strictEqual(readlinkSync(join(fresh, "omo/current")), target);
console.log(JSON.stringify({ scenario: "resume-after-two-interruptions", current: target, smoke: "passed" }));
