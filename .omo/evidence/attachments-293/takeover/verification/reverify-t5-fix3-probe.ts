// Scratch verifier probe: can setDocumentResolver be registered outside a gateway-managed RPC host,
// and which extension wins when a discovered extension loads alongside the -e one?
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { engineRoot } from "../../../../../test/fixtures/attachments/engine/candidate.ts";

const temp = mkdtempSync(join(tmpdir(), "attachment-engine-reverify-"));
const marker = join(temp, "marks.ndjson");
const agentDir = join(temp, "agent");
mkdirSync(join(agentDir, "extensions"), { recursive: true });
mkdirSync(join(temp, "home"));
writeFileSync(join(agentDir, "settings.json"), JSON.stringify({ snapshot: false, disabledBuiltinExtensions: ["mcp"] }));
const extension = (label: string) => `import { appendFileSync } from "node:fs";
export default function (pi) {
	const mark = (phase, result) => appendFileSync(process.env.REVERIFY_MARK, JSON.stringify({ label: ${JSON.stringify(label)}, phase, result }) + "\\n");
	const attempt = phase => { try { pi.setDocumentResolver(async () => ({ status: "attachment_unavailable" })); mark(phase, "registered"); }
		catch (error) { mark(phase, String(error.message)); } };
	attempt("load");
	pi.on("session_start", () => attempt("session_start"));
}
`;
const explicit = join(temp, "explicit-e.ts");
writeFileSync(explicit, extension("explicit-e"));
const env = { PATH: process.env.PATH, HOME: join(temp, "home"), TMPDIR: process.env.TMPDIR, LANG: "en_US.UTF-8", DO_NOT_TRACK: "1",
	OMO_CODING_AGENT_DIR: agentDir, SENPI_CODING_AGENT_DIR: agentDir, OMO_MEMORY_HOME: join(temp, "memory"),
	OMO_OFFLINE: "1", SENPI_OFFLINE: "1", REVERIFY_MARK: marker };

async function scenario(label: string, args: string[], until?: string) {
	writeFileSync(marker, "");
	const proc = Bun.spawn([process.execPath, join(engineRoot, "node_modules/omo-ai/bin/omo.js"), ...args, "-e", explicit],
		{ cwd: temp, stdin: "ignore", stdout: "pipe", stderr: "pipe", env });
	const timer = setTimeout(() => proc.kill("SIGKILL"), 45_000);
	let output = "";
	const drain = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		for await (const chunk of stream) {
			output = (output + decoder.decode(chunk, { stream: true })).slice(-4096);
			if (until && output.includes(until)) proc.kill("SIGTERM");
		}
	};
	await Promise.all([drain(proc.stdout), drain(proc.stderr), proc.exited]);
	clearTimeout(timer);
	const marks = readFileSync(marker, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
	console.log("REVERIFY_T5_FIX3", JSON.stringify({ scenario: label, exit: proc.exitCode, marks }));
}

try {
	await scenario("print-mode", ["-p", "hello", "--session-dir", join(temp, "s1")]);
	await scenario("stdio-rpc-without-listen", ["--mode", "rpc", "--session-dir", join(temp, "s2")]);
	const socket = join(temp, "r.sock");
	await scenario("listen-no-gateway-identity", ["--mode", "rpc", "--listen", `unix://${socket}`, "--session-dir", join(temp, "s3")], "rpc listening on");
	writeFileSync(join(agentDir, "extensions", "discovered.ts"), extension("discovered"));
	await scenario("listen-discovered-beside-e", ["--mode", "rpc", "--listen", `unix://${socket}2`, "--session-dir", join(temp, "s4")], "rpc listening on");
} finally {
	const destination = join(homedir(), ".Trash", `${basename(temp)}-${crypto.randomUUID()}`);
	if (existsSync(temp)) renameSync(temp, destination);
	appendFileSync("/dev/null", "");
	console.log("REVERIFY_T5_FIX3_CLEANUP", basename(temp));
}
