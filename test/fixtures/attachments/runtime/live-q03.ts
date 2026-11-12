import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join, sep } from "node:path";
import { manifestOf, verifyHashes } from "../../../../src/engine/install.ts";
import { isolateQ03Credential } from "./live-q03-auth.ts";
import { verifyQ03PageCoverage } from "./live-q03-coverage.ts";
import { evaluateQ03Evidence } from "./live-q03-evidence.ts";
import { Q03BoundaryError } from "./live-q03-policy.ts";
import { createQ03Relay } from "./live-q03-relay.ts";
import { q03CredentialWritten } from "./live-q03-secret.ts";
import { createQ03Transport } from "./live-q03-transport.ts";
import { pdf, releaseCorpus } from "./scenarios.ts";
import { ledger, RuntimeWorld, sha } from "./world.ts";

const repository = new URL("../../../../", import.meta.url).pathname;
const prompt = [
	"Read all three attached PDFs with zgw_attachment_read before answering.",
	"Use page images where needed, including the rotated page.",
	"Return only JSON with keys fourPage, mixed and rotated.",
	"Each value must be an array of the exact distinct English phrases visible in the corresponding document.",
	"Do not guess or use information outside the attachments.",
].join(" ");

export interface ConfiguredQ03Options {
	readonly candidateRoot: string;
	readonly authPath: string;
	/** Offline tests inject a local synthetic transport. Such a run cannot pass Q03. */
	readonly offlineTransport?: (url: string, init: RequestInit) => Promise<Response>;
	/** Host-only isolation is exercised by offline tests until SDK child isolation is integrated. */
	readonly hostNetworkSandbox?: boolean;
	/**
	 * Operator-approved live mode (2026-11-11): the SDK child sandbox, relay budget, model check, tool guard and
	 * in-memory credential lane stay on; the OMO host itself is not network-sandboxed.
	 */
	readonly liveTransport?: boolean;
}

function contained(root: string, path: string): void {
	const actual = realpathSync(path);
	if (actual !== root && !actual.startsWith(`${root}${sep}`)) throw new Q03BoundaryError("invalid_request");
}

function requireSyntheticTransport(options: ConfiguredQ03Options): void {
	if (options.liveTransport === true) return;
	if (!options.offlineTransport) throw new Q03BoundaryError("host_network_unverified");
}

export async function runConfiguredQ03(options: ConfiguredQ03Options) {
	if (options.hostNetworkSandbox && !options.offlineTransport) throw new Q03BoundaryError("invalid_request");
	if (options.liveTransport === true && options.offlineTransport) throw new Q03BoundaryError("invalid_request");
	requireSyntheticTransport(options);
	const shared: unknown = JSON.parse(readFileSync(options.authPath, "utf8"));
	if (shared === null || typeof shared !== "object" || Array.isArray(shared)) throw new Q03BoundaryError("invalid_request");
	const credential = isolateQ03Credential(Reflect.get(shared, "anthropic-subscription"), Date.now());
	const account = credential.accounts[0];
	if (!account) throw new Q03BoundaryError("invalid_request");
	const actualHome = homedir();
	const oldHome = process.env.HOME;
	const oldTemp = process.env.TMPDIR;
	const root = realpathSync(mkdtempSync("/tmp/q3-live-"));
	const isolatedHome = join(root, "h");
	const isolatedTemp = join(isolatedHome, "t");
	const engine = join(root, "engine");
	const transport = createQ03Transport(options.offlineTransport ?? fetch);
	let relay: ReturnType<typeof createQ03Relay> | undefined;
	let world: RuntimeWorld | undefined;
	let startupAttempted = false;
	let stopped = false;
	try {
		relay = createQ03Relay(transport.send, account.access);
		mkdirSync(join(isolatedHome, ".Trash"), { recursive: true });
		mkdirSync(isolatedTemp);
		cpSync(options.candidateRoot, engine, { recursive: true, verbatimSymlinks: true });
		const engineRoot = realpathSync(engine);
		for (const part of [
			"node_modules/@code-yeongyu/senpi/dist/cli.js",
			"node_modules/@code-yeongyu/senpi/dist/core",
			"node_modules/omo-ai/plugin",
			"node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude",
		]) contained(engineRoot, join(engineRoot, part));
		const manifest = manifestOf("5.1.51", join(repository, "host/omo-check/patches/attachments-293"));
		if (!manifest) throw new Q03BoundaryError("invalid_request");
		verifyHashes(engineRoot, manifest, "patchedSha256");
		process.env.HOME = isolatedHome;
		process.env.TMPDIR = isolatedTemp;
		startupAttempted = true;
		world = await RuntimeWorld.start("pages", {
			q03: {
				candidateRoot: engineRoot, authPath: options.authPath, relayOrigin: relay.origin, protectedHome: actualHome,
				...(options.hostNetworkSandbox ? { hostNetworkSandbox: { allowedTcpPort: Number(new URL(relay.origin).port), sdkBroker: true } } : {}),
			},
		});
		const modelResponse = await fetch(`${world.server.webUrl}/api/model`, { signal: AbortSignal.timeout(20_000) });
		if (!modelResponse.ok) throw new Q03BoundaryError("invalid_request");
		const model: unknown = await modelResponse.json();
		if (model === null || typeof model !== "object" ||
			Reflect.get(Reflect.get(model, "current") ?? {}, "provider") !== "anthropic-subscription" ||
			Reflect.get(Reflect.get(model, "current") ?? {}, "id") !== "claude-opus-5-5" ||
			Reflect.get(model, "pending") !== null) throw new Q03BoundaryError("invalid_request");
		await world.open("main", world.draft());
		const socket = await world.web.connect();
		const sessionId = world.server.mainSessionId;
		if (!sessionId) throw new Q03BoundaryError("invalid_request");
		const draft = world.draft();
		const ids: string[] = [];
		const documents: { id: string; sha256: string; pages: number }[] = [];
		const digests: Record<string, string> = {};
		for (const [label, source, pages] of [["fourPage", "all", 4], ["mixed", "mixed", 1], ["rotated", "rotated", 1]] as const) {
			const bytes = await pdf(source);
			world.files.file(`${label}.pdf`, bytes);
			const picked = await world.pick("main", draft, `${label}.pdf`);
			const state = await world.settled(picked.attachmentId);
			if (state.state !== "ready" || state.readMode !== "pages") throw new Q03BoundaryError("invalid_request");
			ids.push(picked.attachmentId);
			digests[label] = sha(bytes);
			documents.push({ id: picked.attachmentId, sha256: sha(bytes), pages });
		}
		const eventMark = socket.events.length;
		const nativeMark = world.server.rpcEvents.length;
		const completed = socket.wait((event) => event.type === "turn.completed" && event.conv === "main", eventMark, 120_000);
		const failed = socket.wait((event) => event.type === "error" && event.conv === "main", eventMark, 120_000);
		void completed.catch(() => {});
		void failed.catch(() => {});
		const exhausted = relay.budgetExceeded.then(() => { throw new Q03BoundaryError("request_budget"); });
		const submissionId = world.send("main", prompt, ids);
		const settled = await Promise.race([completed, failed, exhausted]);
		if (settled.type === "error") {
			const data = settled.data;
			const message = data !== null && typeof data === "object" ? Reflect.get(data, "message") : undefined;
			if (typeof message === "string" && /429|rate.?limit|quota|usage limit/i.test(message)) {
				throw new Q03BoundaryError("credential_unavailable");
			}
			throw new Q03BoundaryError("provider_failure");
		}
		const observedModels = await transport.finish();
		const native = world.server.rpcEvents.slice(nativeMark);
		const proof = evaluateQ03Evidence({
			events: socket.events.slice(eventMark),
			native,
			ids, sessionId, submissionId, requests: relay.used, observedModels,
		});
		const coverage = verifyQ03PageCoverage(native, documents, sessionId, relay.images);
		return {
			status: options.offlineTransport ? "unexercised" as const : "passed" as const,
			proof: { ...proof, coverage, provider: "anthropic-subscription", model: "claude-opus-5-5", observedModels, digests },
		};
	} finally {
		try {
			if (world) {
				const native = world.server.rpcEvents.filter((event) =>
					event.sessionId === world?.server.mainSessionId && event.toolName === "zgw_attachment_read");
				ledger.resources.push({ kind: "q03-native-counts", state: JSON.stringify({
					started: native.filter((event) => event.type === "tool_execution_start").length,
					succeeded: native.filter((event) => event.type === "tool_execution_end" && event.isError === false).length,
					failed: native.filter((event) => event.type === "tool_execution_end" && event.isError === true).length,
				}) });
				for (const line of world.server.harness.processLog().split("\n")) {
					if (line.startsWith("Q03_SDK_SHAPE ")) ledger.resources.push({ kind: "q03-sdk-shape", state: line });
				}
				await world.stop();
				stopped = true;
			} else if (!startupAttempted) stopped = true;
		} finally {
			try {
				if (relay) ledger.resources.push({ kind: "q03-relay-counts", state: JSON.stringify({ used: relay.used, denied: relay.denied }) });
				const errors: unknown[] = [];
				try { relay?.close(); } catch (error) { errors.push(error); }
				try { await transport.close(); } catch (error) { errors.push(error); }
				if (errors.length) {
					stopped = false;
					throw new AggregateError(errors, "q03_transport_cleanup_failed");
				}
			}
			finally {
				try { releaseCorpus(); }
				finally {
					for (const resource of ledger.resources) {
						if (resource.path) resource.path = resource.path.replaceAll(root, "<q03-temp>").replaceAll(actualHome, "~");
						resource.state = resource.state.replaceAll(root, "<q03-temp>").replaceAll(actualHome, "~");
					}
					if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
					if (oldTemp === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = oldTemp;
					if (stopped) {
						let credentialWritten: boolean;
						try { credentialWritten = q03CredentialWritten(root, [account.access, account.refresh]); }
						catch {
							ledger.resources.push({ kind: "q03-root", path: `/tmp/${basename(root)}`, state: "retained-credential-scan-failed" });
							throw new Q03BoundaryError("credential_scan_failed");
						}
						if (credentialWritten) {
							ledger.resources.push({ kind: "q03-root", path: `/tmp/${basename(root)}`, state: "retained-credential-written" });
							throw new Q03BoundaryError("credential_written");
						}
						const name = `${basename(root)}-${Date.now()}`;
						try {
							renameSync(root, join(actualHome, ".Trash", name));
							ledger.resources.push({ kind: "q03-root", path: `~/.Trash/${name}`, state: "trashed" });
						} catch (error) {
							ledger.resources.push({ kind: "q03-root", path: `/tmp/${basename(root)}`, state: "retained" });
							throw error;
						}
					} else {
						ledger.resources.push({ kind: "q03-root", path: `/tmp/${basename(root)}`, state: "retained-cleanup-unconfirmed" });
					}
				}
			}
		}
	}
}
