// Scratch verifier probe: with the gateway's launch shape (no extension-discovery opt-out), who owns the resolver?
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";

const temp = mkdtempSync(join(tmpdir(), "attachment-engine-reverify-"));
const marker = join(temp, "marks.ndjson");
const agentDir = join(temp, "agent");
mkdirSync(join(agentDir, "extensions"), { recursive: true });
mkdirSync(join(temp, "home"));
writeFileSync(marker, "");
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"] }));
const extension = (label: string) => `import { appendFileSync } from "node:fs";
export default function (pi) {
	try { pi.setDocumentResolver(async () => ({ status: "attachment_unavailable" }));
		appendFileSync(process.env.REVERIFY_MARK, JSON.stringify({ label: ${JSON.stringify(label)}, result: "registered" }) + "\\n"); }
	catch (error) { appendFileSync(process.env.REVERIFY_MARK, JSON.stringify({ label: ${JSON.stringify(label)}, result: String(error.message) }) + "\\n"); }
}
`;
const explicit = join(temp, "gateway-like-e.ts");
writeFileSync(explicit, extension("gateway-like-e"));
writeFileSync(join(agentDir, "extensions", "discovered.ts"), extension("discovered-user-extension"));
try {
	const proc = Bun.spawn([process.execPath, join(engineRoot, "node_modules/omo-ai/bin/omo.js"), "--mode", "rpc", "--session-dir", join(temp, "s"), "-e", explicit],
		{ cwd: temp, stdin: "ignore", stdout: "ignore", stderr: "ignore", env: { PATH: process.env.PATH, HOME: join(temp, "home"), TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8",
			DO_NOT_TRACK: "1", OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir, OMO_MEMORY_HOME: join(temp, "memory"), OMO_OFFLINE: "1", SENPI_OFFLINE: "1", REVERIFY_MARK: marker } });
	const timer = setTimeout(() => proc.kill("SIGKILL"), 45_000);
	await proc.exited;
	clearTimeout(timer);
	console.log("REVERIFY_T5_FIX3_ORDER", JSON.stringify({ exit: proc.exitCode, marks: readFileSync(marker, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) }));
} finally {
	if (existsSync(temp)) renameSync(temp, join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`));
}
