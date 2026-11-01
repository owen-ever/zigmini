import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { say, type Text } from "./server-text.ts";

/**
 * Improvement 250: the formal verification setting. One overall switch plus one switch per tool in FORMAL_TOOLS (only
 * TLA+/TLC today; later tools are new registry entries). Turning a tool on while the overall switch is on installs it
 * with Homebrew (`brew install <package>`, never `brew link`, so the system java stays as it is) and downloads its
 * pinned files with a size and SHA-256 check. A failed install leaves that switch off; a missing Homebrew leaves the
 * overall switch off. The state is one JSON file in the data dir; installed files live in <home>/formal-tools.
 */

export const FORMAL_VERIFICATION_PATH = "/api/settings/formal-verification";
export const FORMAL_TOOLS_PATH = `${FORMAL_VERIFICATION_PATH}/tools`;

export interface FormalArtifact { readonly name: string; readonly url: string; readonly sha256: string; readonly size: number }
export interface FormalTool {
	readonly id: string;
	readonly label: string;
	readonly description: Text;
	/** Homebrew formulas; each must provide `<brew --prefix formula>/bin/java` when `java` names it. */
	readonly brew: readonly string[];
	readonly java?: string;
	readonly artifacts: readonly FormalArtifact[];
	/** Default of the tool switch; the overall switch is off by default. */
	readonly defaultOn: boolean;
}

export const FORMAL_TOOLS: readonly FormalTool[] = [{
	id: "tla-tlc",
	label: "TLA+ (TLC 1.7.4)",
	description: {
		en: "Checks every execution order of concurrent designs (such as session replacement). Installs Homebrew openjdk@21 and tla2tools.jar 1.7.4.",
		ko: "동시 실행 설계(세션 교체 등)의 모든 실행 순서를 검사합니다. Homebrew openjdk@21과 tla2tools.jar 1.7.4를 설치합니다.",
	},
	brew: ["openjdk@21"],
	java: "openjdk@21",
	artifacts: [{
		name: "tla2tools-1.7.4.jar",
		url: "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar",
		sha256: "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88",
		size: 2274532,
	}],
	defaultOn: true,
}];

export interface FormalSettings { readonly enabled: boolean; readonly tools: Readonly<Record<string, boolean>> }
export type ToolStatus = "off" | "not_installed" | "installing" | "installed" | "failed";
export interface ToolState {
	readonly id: string; readonly label: string; readonly description: string;
	readonly enabled: boolean; readonly status: ToolStatus; readonly error: string | null;
}
export interface FormalState { readonly enabled: boolean; readonly busy: boolean; readonly error: string | null; readonly tools: readonly ToolState[] }
export interface Installed { readonly java: string | null; readonly files: Readonly<Record<string, string>> }

export const FORMAL_ERRORS: Readonly<Record<string, Text>> = {
	brew_missing: { en: "Homebrew (brew) was not found. Install Homebrew from https://brew.sh, then turn this on again.", ko: "Homebrew(brew)를 찾지 못했습니다. https://brew.sh 에서 Homebrew를 설치한 뒤 다시 켜세요." },
	brew_failed: { en: "brew install failed.", ko: "brew install이 실패했습니다." },
	java_missing: { en: "The installed Java was not found.", ko: "설치한 Java를 찾지 못했습니다." },
	download_failed: { en: "The tool files could not be downloaded.", ko: "도구 파일을 내려받지 못했습니다." },
	size_mismatch: { en: "The size of the downloaded file differs from the pinned value.", ko: "내려받은 파일의 크기가 고정값과 다릅니다." },
	hash_mismatch: { en: "The SHA-256 of the downloaded file differs from the pinned value.", ko: "내려받은 파일의 SHA-256이 고정값과 다릅니다." },
	install_failed: { en: "No enabled tool could be installed, so formal verification was turned off.", ko: "켜진 도구를 하나도 설치하지 못해 형식 검증을 껐습니다." },
};

/** The error text of a code in the current language; an unknown code stays as the code. */
function errorText(code: string): string {
	const text = FORMAL_ERRORS[code];
	return text === undefined ? code : say(text);
}

export function readFormalSettings(file: string, tools: readonly FormalTool[] = FORMAL_TOOLS): FormalSettings {
	let raw: unknown = null;
	try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { raw = null; }
	const body = typeof raw === "object" && raw !== null ? raw as { enabled?: unknown; tools?: unknown } : {};
	const saved = typeof body.tools === "object" && body.tools !== null ? body.tools as Record<string, unknown> : {};
	const out: Record<string, boolean> = {};
	for (const tool of tools) out[tool.id] = typeof saved[tool.id] === "boolean" ? saved[tool.id] as boolean : tool.defaultOn;
	return { enabled: body.enabled === true, tools: out };
}

export function writeFormalSettings(file: string, settings: FormalSettings): void {
	const dir = dirname(file);
	mkdirSync(dir, { recursive: true });
	const temp = join(dir, `.${basename(file)}.${process.pid}.${crypto.randomUUID()}.tmp`);
	try {
		writeFileSync(temp, `${JSON.stringify(settings)}\n`);
		renameSync(temp, file);
	} catch (error) {
		rmSync(temp, { force: true });
		throw error;
	}
}

export function sha256File(path: string): string {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** The installed files of one tool, or null when any pinned file or the recorded java is missing or does not match. */
export function installedTool(tool: FormalTool, toolsDir: string): Installed | null {
	const files: Record<string, string> = {};
	for (const artifact of tool.artifacts) {
		const path = join(toolsDir, tool.id, artifact.name);
		if (!existsSync(path) || statSync(path).size !== artifact.size || sha256File(path) !== artifact.sha256) return null;
		files[artifact.name] = path;
	}
	let java: string | null = null;
	if (tool.java !== undefined) {
		try { java = (JSON.parse(readFileSync(join(toolsDir, tool.id, "java.json"), "utf8")) as { java?: unknown }).java as string; }
		catch { return null; }
		if (typeof java !== "string" || !existsSync(java)) return null;
	}
	return { java, files };
}

export interface RunResult { readonly code: number; readonly stdout: string; readonly stderr: string }
export interface FormalDeps {
	/** The brew executable, or null when Homebrew is not installed. */
	readonly brew: () => string | null;
	readonly run: (cmd: string, args: readonly string[]) => Promise<RunResult>;
	readonly fetch: (url: string) => Promise<Response>;
}

export function findBrew(env: Record<string, string | undefined> = process.env, exists: (path: string) => boolean = existsSync): string | null {
	const candidates = env.ZGW_BREW_BIN !== undefined ? [env.ZGW_BREW_BIN] : ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"];
	return candidates.find((path) => path.length > 0 && exists(path)) ?? null;
}

export function defaultFormalDeps(env: Record<string, string | undefined> = process.env): FormalDeps {
	return {
		brew: () => findBrew(env),
		run: async (cmd, args) => {
			const child = Bun.spawn([cmd, ...args], { stdout: "pipe", stderr: "pipe", env: { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1" } });
			const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
			return { code, stdout, stderr };
		},
		fetch: (url) => fetch(url, { redirect: "follow" }),
	};
}

class InstallError extends Error {
	constructor(readonly code: string, readonly detail = "") { super(code); }
}

/** Installs one tool. Throws InstallError; leaves no partial download behind. */
export async function installTool(tool: FormalTool, toolsDir: string, deps: FormalDeps): Promise<Installed> {
	const brew = deps.brew();
	if (brew === null) throw new InstallError("brew_missing");
	for (const formula of tool.brew) {
		const listed = await deps.run(brew, ["list", "--versions", formula]);
		if (listed.code === 0 && listed.stdout.trim() !== "") continue;
		const result = await deps.run(brew, ["install", formula]);
		if (result.code !== 0) throw new InstallError("brew_failed", `${formula}: ${result.stderr.trim().split("\n").slice(-3).join(" ")}`);
	}
	const dir = join(toolsDir, tool.id);
	mkdirSync(dir, { recursive: true });
	if (tool.java !== undefined) {
		const prefix = await deps.run(brew, ["--prefix", tool.java]);
		const java = join(prefix.stdout.trim(), "bin/java");
		if (prefix.code !== 0 || prefix.stdout.trim() === "" || !existsSync(java)) throw new InstallError("java_missing", tool.java);
		writeFileSync(join(dir, "java.json"), `${JSON.stringify({ java })}\n`);
	}
	for (const artifact of tool.artifacts) {
		const target = join(dir, artifact.name);
		if (existsSync(target) && statSync(target).size === artifact.size && sha256File(target) === artifact.sha256) continue;
		let bytes: Uint8Array;
		try {
			const response = await deps.fetch(artifact.url);
			if (!response.ok) throw new InstallError("download_failed", `HTTP ${response.status}`);
			bytes = new Uint8Array(await response.arrayBuffer());
		} catch (error) {
			if (error instanceof InstallError) throw error;
			throw new InstallError("download_failed", error instanceof Error ? error.message : String(error));
		}
		if (bytes.byteLength !== artifact.size) throw new InstallError("size_mismatch", `${artifact.name}: ${bytes.byteLength}`);
		const hash = createHash("sha256").update(bytes).digest("hex");
		if (hash !== artifact.sha256) throw new InstallError("hash_mismatch", artifact.name);
		const temp = `${target}.${process.pid}.tmp`;
		writeFileSync(temp, bytes);
		renameSync(temp, target);
	}
	const installed = installedTool(tool, toolsDir);
	if (installed === null) throw new InstallError("java_missing", tool.id);
	return installed;
}

function message(error: unknown): string {
	if (error instanceof InstallError) return `${errorText(error.code)}${error.detail ? ` (${error.detail})` : ""}`;
	return error instanceof Error ? error.message : String(error);
}

export class FormalVerification {
	private settings: FormalSettings;
	private readonly status = new Map<string, { status: ToolStatus; error: string | null }>();
	private error: string | null = null;
	private running: Promise<void> | null = null;

	constructor(readonly file: string, readonly toolsDir: string, private readonly deps: FormalDeps,
		private readonly publish: (state: FormalState) => void = () => {}, readonly tools: readonly FormalTool[] = FORMAL_TOOLS) {
		this.settings = readFormalSettings(file, tools);
	}

	/** Resolves when the install started by the last change has ended (tests and shutdown). */
	idle(): Promise<void> { return this.running ?? Promise.resolve(); }

	state(): FormalState {
		return {
			enabled: this.settings.enabled, busy: this.running !== null, error: this.error,
			tools: this.tools.map((tool) => {
				const enabled = this.settings.tools[tool.id] === true;
				const known = this.status.get(tool.id);
				const status: ToolStatus = known?.status === "installing" ? "installing"
					: installedTool(tool, this.toolsDir) !== null ? "installed"
					: known?.status === "failed" ? "failed" : enabled ? "not_installed" : "off";
				return { id: tool.id, label: tool.label, description: say(tool.description), enabled, status, error: status === "failed" ? known?.error ?? null : null };
			}),
		};
	}

	private save(settings: FormalSettings): void {
		writeFormalSettings(this.file, settings);
		this.settings = settings;
	}

	/** Returns "busy" while an install runs, "unknown_tool" for an id not in the registry, else the new state. */
	setEnabled(enabled: boolean): FormalState | "busy" {
		if (this.running) return "busy";
		this.error = null;
		if (!enabled) {
			this.save({ ...this.settings, enabled: false });
			return this.emit();
		}
		if (this.deps.brew() === null) {
			this.save({ ...this.settings, enabled: false });
			this.error = errorText("brew_missing");
			return this.emit();
		}
		this.save({ ...this.settings, enabled: true });
		const wanted = this.tools.filter((tool) => this.settings.tools[tool.id] === true);
		this.start(wanted, true);
		return this.emit();
	}

	setTool(id: string, enabled: boolean): FormalState | "busy" | "unknown_tool" {
		const tool = this.tools.find((candidate) => candidate.id === id);
		if (tool === undefined) return "unknown_tool";
		if (this.running) return "busy";
		this.error = null;
		this.status.delete(id);
		this.save({ ...this.settings, tools: { ...this.settings.tools, [id]: enabled } });
		if (enabled && this.settings.enabled) this.start([tool], false);
		return this.emit();
	}

	private start(tools: readonly FormalTool[], overall: boolean): void {
		const pending = tools.filter((tool) => installedTool(tool, this.toolsDir) === null);
		if (pending.length === 0) return;
		for (const tool of pending) this.status.set(tool.id, { status: "installing", error: null });
		this.running = (async () => {
			let failed = 0;
			for (const tool of pending) {
				try {
					await installTool(tool, this.toolsDir, this.deps);
					this.status.set(tool.id, { status: "installed", error: null });
				} catch (error) {
					failed++;
					this.status.set(tool.id, { status: "failed", error: message(error) });
					this.save({ ...this.settings, tools: { ...this.settings.tools, [tool.id]: false } });
				}
				this.emit();
			}
			if (overall && failed === tools.length) {
				this.save({ ...this.settings, enabled: false });
				this.error = errorText("install_failed");
			}
		})().finally(() => {
			this.running = null;
			this.emit();
		});
	}

	private emit(): FormalState {
		const state = this.state();
		this.publish(state);
		return state;
	}
}

/** GET (both ports) and PUT (trusted web port) of FORMAL_VERIFICATION_PATH and FORMAL_TOOLS_PATH/<id>. */
export async function handleFormalVerification(req: Request, url: URL, trusted: boolean, formal: FormalVerification): Promise<Response | null> {
	const root = url.pathname === FORMAL_VERIFICATION_PATH;
	const toolId = url.pathname.startsWith(`${FORMAL_TOOLS_PATH}/`) ? decodeURIComponent(url.pathname.slice(FORMAL_TOOLS_PATH.length + 1)) : null;
	if (!root && toolId === null) return null;
	const json = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
	if (req.method === "GET" && root) return json(formal.state());
	if (req.method !== "PUT") return null;
	if (!trusted) return json({ error: "forbidden" }, 403);
	const body = (await req.json().catch(() => null)) as { enabled?: unknown } | null;
	if (typeof body?.enabled !== "boolean") return json({ error: "enabled_required" }, 400);
	const result = root ? formal.setEnabled(body.enabled) : formal.setTool(toolId!, body.enabled);
	if (result === "busy") return json({ error: "busy", state: formal.state() }, 409);
	if (result === "unknown_tool") return json({ error: "unknown_tool" }, 404);
	return json(result);
}

// ---- The check entry point (bun run formal:check) ----

export interface CheckDeps {
	readonly run: (cmd: string, args: readonly string[], cwd: string) => Promise<number>;
	readonly log: (line: string) => void;
}
export type CheckExit = 0 | 1;
export interface CheckOptions { readonly repo: string; readonly settingsFile: string; readonly toolsDir: string; readonly timeoutS: number }

/** TLA+ models are specs/tla/<Name>.tla with a matching <Name>.cfg (the plan's first stage). */
export function tlaModels(repo: string): { spec: string; cfg: string }[] {
	const dir = join(repo, "specs/tla");
	if (!existsSync(dir)) return [];
	return readdirSync(dir).filter((name) => name.endsWith(".cfg")).sort().flatMap((cfg) => {
		const spec = `${cfg.replace(/_[^_]*\.cfg$|\.cfg$/, "")}.tla`;
		return existsSync(join(dir, spec)) ? [{ spec: join(dir, spec), cfg: join(dir, cfg) }] : [];
	});
}

/**
 * 0: every enabled, installed tool passed or was skipped with a notice; 1: a check failed. Off, not installed and no
 * model are skips, not failures, so a project without formal verification is not blocked.
 */
export async function formalCheck(options: CheckOptions, deps: CheckDeps, tools: readonly FormalTool[] = FORMAL_TOOLS): Promise<CheckExit> {
	const settings = readFormalSettings(options.settingsFile, tools);
	if (!settings.enabled) {
		deps.log("형식 검증: 설정에서 꺼져 있어 건너뜁니다.");
		return 0;
	}
	let failed = false;
	for (const tool of tools) {
		if (settings.tools[tool.id] !== true) { deps.log(`${tool.label}: 설정에서 꺼져 있어 건너뜁니다.`); continue; }
		const installed = installedTool(tool, options.toolsDir);
		if (installed === null) { deps.log(`${tool.label}: 설치되지 않아 건너뜁니다. 설정에서 이 도구를 다시 켜면 설치합니다.`); continue; }
		if (tool.id !== "tla-tlc") continue;
		const models = tlaModels(options.repo);
		if (models.length === 0) { deps.log(`${tool.label}: 검사할 모델(specs/tla/*.tla + .cfg)이 없어 건너뜁니다.`); continue; }
		const jar = installed.files[tool.artifacts[0]!.name]!;
		for (const model of models) {
			const meta = join(options.toolsDir, tool.id, "states", crypto.randomUUID());
			const code = await deps.run("perl", ["-e", "alarm shift; exec @ARGV", String(options.timeoutS), installed.java!, "-XX:+UseParallelGC",
				"-cp", jar, "tlc2.TLC", "-workers", "auto", "-metadir", meta, "-config", model.cfg, model.spec], dirname(model.spec));
			rmSync(meta, { recursive: true, force: true });
			deps.log(`${tool.label}: ${basename(model.cfg)} ${code === 0 ? "통과" : `실패(종료 코드 ${code})`}`);
			if (code !== 0) failed = true;
		}
	}
	return failed ? 1 : 0;
}
