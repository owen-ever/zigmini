import type { InstallKind } from "../../runtime/install-kind.ts";
import { isWindows } from "../../runtime/platform.ts";
import { endTree } from "../../runtime/windows-process.ts";
import type { Candidate, Collector, Verdict } from "../types.ts";

/** Runs `docker <args>` as an argument array (no shell). `null` = no docker CLI on PATH. */
export type DockerRun = (args: readonly string[]) => Promise<{ code: number; stdout: string; stderr: string } | null>;
export interface DockerDeps { installKind: InstallKind; run: DockerRun; now: () => number }

export const REPOSITORY = "zigmini-gateway";
const PROTECTED_TAGS = new Set(["dev", "previous", "<none>"]);
const TAG = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/;
const UNITS: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12 };

/** Bug 324: a hung Docker must not hold GET /api/housekeeping past the web server's idle timeout. */
export const DOCKER_TIMEOUT_MS = 5_000;
export const DOCKER_TIMEOUT_CODE = 124;

/**
 * Runs the docker CLI in its own process group. After `timeoutMs` the whole group gets SIGKILL (no orphan
 * docker child stays behind) and the call answers exit code 124, which every caller reads as "docker unusable".
 * Not on Windows (bug 1030): a program in a group of its own has no console there, and each plugin that docker starts then opened a black
 * window, the first right after setup. There it keeps the console that windowsHide hides, and endTree() stops what it started.
 */
export function dockerRunner(bin = "docker", timeoutMs = DOCKER_TIMEOUT_MS, platform: string = process.platform): DockerRun {
	const group = isWindows(platform) ? {} : { detached: true };
	return async (args) => {
		let proc;
		try {
			proc = Bun.spawn([bin, ...args], { stdin: "ignore", stdout: "pipe", stderr: "pipe", windowsHide: true, ...group });
		} catch {
			return null;
		}
		let timedOut = false;
		const timer = setTimeout(() => {
			timedOut = true;
			try {
				if (isWindows(platform)) endTree(proc.pid);
				else process.kill(-proc.pid, "SIGKILL");
			} catch {}
		}, timeoutMs);
		try {
			const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
			return timedOut ? { code: DOCKER_TIMEOUT_CODE, stdout: "", stderr: "docker_timeout" } : { code, stdout, stderr };
		} finally {
			clearTimeout(timer);
		}
	};
}

export const systemDockerRun: DockerRun = dockerRunner();

/** Docker's human sizes are decimal (`1.5GB` = 1.5e9 bytes). */
export function parseDockerSize(text: string): number | null {
	const m = /^([\d.]+)\s*([kMGT]?B)$/i.exec(text.trim());
	const unit = m && UNITS[m[2]!.toLowerCase()];
	return m && unit ? Math.round(Number(m[1]) * unit) : null;
}

export function jsonLines(stdout: string): Record<string, unknown>[] {
	const out: Record<string, unknown>[] = [];
	for (const line of stdout.split("\n")) {
		if (!line.trim()) continue;
		try {
			const value = JSON.parse(line);
			if (value && typeof value === "object") out.push(value as Record<string, unknown>);
		} catch {}
	}
	return out;
}

export async function dockerUsable(deps: DockerDeps): Promise<boolean> {
	if (deps.installKind !== "npm") return false;
	const info = await deps.run(["info"]);
	return info !== null && info.code === 0;
}

interface Image { tag: string; id: string; bytes: number | null; createdAt: number | null }

async function images(deps: DockerDeps): Promise<Image[] | null> {
	const out = await deps.run(["images", REPOSITORY, "--format", "{{json .}}"]);
	if (!out || out.code !== 0) return null;
	return jsonLines(out.stdout)
		.filter((i) => i.Repository === REPOSITORY && typeof i.Tag === "string" && typeof i.ID === "string")
		.map((i) => ({ tag: i.Tag as string, id: i.ID as string, bytes: typeof i.Size === "string" ? parseDockerSize(i.Size) : null, createdAt: created(i.CreatedAt) }));
}

/** `2026-10-04 16:00:00 +0900 KST` -> epoch ms. */
function created(value: unknown): number | null {
	if (typeof value !== "string") return null;
	const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})/.exec(value);
	if (!m) return null;
	const at = Date.parse(`${m[1]}T${m[2]}${m[3]}:${m[4]}`);
	return Number.isNaN(at) ? null : at;
}

export const dockerImage: Collector<DockerDeps> = {
	name: "docker-image",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "irreversible",

	async find(deps) {
		if (!(await dockerUsable(deps))) return [];
		const list = await images(deps);
		if (!list) return [];
		return list
			.filter((i) => !PROTECTED_TAGS.has(i.tag) && TAG.test(i.tag))
			.map((i): Candidate => ({
				id: `docker-image:${i.tag}`,
				collector: "docker-image",
				target: `${REPOSITORY}:${i.tag}`,
				reason: "old_tag",
				ageMs: i.createdAt === null ? null : Math.max(0, deps.now() - i.createdAt),
				bytes: i.bytes,
				details: { tag: i.tag, imageId: i.id },
			}));
	},

	async judge(c, deps): Promise<Verdict> {
		const tag = c.details?.tag;
		const imageId = c.details?.imageId;
		if (typeof tag !== "string" || typeof imageId !== "string" || !TAG.test(tag)) return { kind: "keep", why: "unreadable_candidate" };
		if (PROTECTED_TAGS.has(tag)) return { kind: "keep", why: "protected_tag" };
		if (!(await dockerUsable(deps))) return { kind: "keep", why: "docker_unavailable" };
		const list = await images(deps);
		if (!list) return { kind: "keep", why: "docker_images_failed" };
		if (!list.some((i) => i.tag === tag && i.id === imageId)) return { kind: "keep", why: "image_changed" };
		const ps = await deps.run(["ps", "-a", "--filter", `ancestor=${imageId}`, "-q"]);
		if (!ps || ps.code !== 0) return { kind: "keep", why: "docker_ps_failed" };
		if (ps.stdout.trim() !== "") return { kind: "keep", why: "in_use" };
		return { kind: "act", why: "unused_old_tag", evidence: { tag, imageId, containers: 0 } };
	},

	async act(c, deps) {
		const tag = c.details?.tag;
		if (typeof tag !== "string" || !TAG.test(tag) || PROTECTED_TAGS.has(tag)) return { ok: false, method: "docker_rmi", error: "bad_tag" };
		const out = await deps.run(["image", "rm", `${REPOSITORY}:${tag}`]);
		if (!out) return { ok: false, method: "docker_rmi", error: "docker_missing" };
		return out.code === 0 ? { ok: true, method: "docker_rmi" } : { ok: false, method: "docker_rmi", error: out.stderr.trim() || `exit_${out.code}` };
	},
};
