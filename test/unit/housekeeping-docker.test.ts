import { expect, test } from "bun:test";
import { dockerBuildCache } from "../../src/housekeeping/collectors/docker-build-cache.ts";
import { type DockerDeps, type DockerRun, dockerImage, parseDockerSize } from "../../src/housekeeping/collectors/docker-image.ts";
import { createHousekeeping } from "../../src/housekeeping/engine.ts";
import { bind } from "../../src/housekeeping/registry.ts";
import type { AuditLine } from "../../src/housekeeping/audit.ts";

const NOW = Date.UTC(2026, 10, 4, 7, 0, 0);

interface Image { Repository: string; Tag: string; ID: string; Size: string; CreatedAt: string }

function img(tag: string, id: string, extra: Partial<Image> = {}): Image {
	return { Repository: "zigmini-gateway", Tag: tag, ID: id, Size: "1.5GB", CreatedAt: "2026-10-04 16:00:00 +0900 KST", ...extra };
}

/** A fake docker CLI: records every argument array, answers from a small in-memory state. Never spawns anything. */
function fakeDocker(state: { images: Image[]; usedBy?: Record<string, string[]>; info?: number; missing?: boolean; psFails?: boolean; rmCode?: number; df?: string }) {
	const calls: string[][] = [];
	const run: DockerRun = async (args) => {
		calls.push([...args]);
		if (state.missing) return null;
		const ok = (stdout: string) => ({ code: 0, stdout, stderr: "" });
		switch (args[0]) {
			case "info":
				return { code: state.info ?? 0, stdout: "", stderr: state.info ? "Cannot connect to the Docker daemon" : "" };
			case "images":
				return ok(state.images.filter((i) => i.Repository === args[1]).map((i) => JSON.stringify(i)).join("\n"));
			case "ps": {
				if (state.psFails) return { code: 1, stdout: "", stderr: "boom" };
				const filter = args[args.indexOf("--filter") + 1] ?? "";
				const id = filter.replace(/^ancestor=/, "");
				return ok((state.usedBy?.[id] ?? []).join("\n"));
			}
			case "image":
				return { code: state.rmCode ?? 0, stdout: "", stderr: state.rmCode ? "conflict" : "" };
			case "system":
				return ok(state.df ?? "");
			default:
				throw new Error(`unexpected docker call ${args.join(" ")}`);
		}
	};
	return { run, calls };
}

function deps(run: DockerRun, kind: "npm" | "checkout" = "npm"): DockerDeps {
	return { installKind: kind, run, now: () => NOW };
}

function memoryAudit() {
	const lines: AuditLine[] = [];
	return { lines, append: (line: AuditLine) => void lines.push(line) };
}

test("dev, previous and <none> tags are not listed; other tags are", async () => {
	const docker = fakeDocker({ images: [img("dev", "aaa"), img("previous", "bbb"), img("<none>", "ccc"), img("0.7.0-beta.3", "ddd")] });
	const found = await dockerImage.find(deps(docker.run));
	expect(found.map((c) => c.id)).toEqual(["docker-image:0.7.0-beta.3"]);
	expect(found[0]).toMatchObject({ collector: "docker-image", target: "zigmini-gateway:0.7.0-beta.3", bytes: 1.5 * 1000 ** 3, ageMs: 31 * 24 * 3600 * 1000, details: { tag: "0.7.0-beta.3", imageId: "ddd" } });
	expect(docker.calls).toContainEqual(["images", "zigmini-gateway", "--format", "{{json .}}"]);
});

test("judge keeps dev and previous even when handed such a candidate", async () => {
	const docker = fakeDocker({ images: [img("dev", "aaa"), img("previous", "bbb")] });
	for (const tag of ["dev", "previous"]) {
		const c = { id: `docker-image:${tag}`, collector: "docker-image", target: `zigmini-gateway:${tag}`, reason: "old_tag", ageMs: 0, bytes: 0, details: { tag, imageId: tag === "dev" ? "aaa" : "bbb" } };
		expect(await dockerImage.judge(c, deps(docker.run))).toEqual({ kind: "keep", why: "protected_tag" });
	}
});

test("an image used by a stopped container is kept; an unused old tag is acted on", async () => {
	const docker = fakeDocker({ images: [img("0.7.0-beta.2", "used"), img("0.7.0-beta.1", "free")], usedBy: { used: ["c0ffee"] } });
	const d = deps(docker.run);
	const found = await dockerImage.find(d);
	const verdicts = await Promise.all(found.map((c) => dockerImage.judge(c, d)));
	expect(verdicts).toEqual([
		{ kind: "keep", why: "in_use" },
		{ kind: "act", why: "unused_old_tag", evidence: { tag: "0.7.0-beta.1", imageId: "free", containers: 0 } },
	]);
	expect(docker.calls).toContainEqual(["ps", "-a", "--filter", "ancestor=used", "-q"]);
});

test("a failing docker ps keeps the image", async () => {
	const docker = fakeDocker({ images: [img("old", "x1")], psFails: true });
	const d = deps(docker.run);
	const [c] = await dockerImage.find(d);
	expect(await dockerImage.judge(c!, d)).toEqual({ kind: "keep", why: "docker_ps_failed" });
});

test("judge keeps an image whose tag now points at another id or is gone", async () => {
	const docker = fakeDocker({ images: [img("old", "x1")] });
	const d = deps(docker.run);
	const [c] = await dockerImage.find(d);
	const moved = fakeDocker({ images: [img("old", "x2")] });
	expect(await dockerImage.judge(c!, deps(moved.run))).toEqual({ kind: "keep", why: "image_changed" });
	const gone = fakeDocker({ images: [] });
	expect(await dockerImage.judge(c!, deps(gone.run))).toEqual({ kind: "keep", why: "image_changed" });
});

test("act runs docker image rm with the tag and without -f", async () => {
	const docker = fakeDocker({ images: [img("old", "x1")] });
	const d = deps(docker.run);
	const [c] = await dockerImage.find(d);
	expect(await dockerImage.act(c!, d)).toEqual({ ok: true, method: "docker_rmi" });
	const rm = docker.calls.filter((a) => a[0] === "image");
	expect(rm).toEqual([["image", "rm", "zigmini-gateway:old"]]);
	expect(docker.calls.flat()).not.toContain("-f");
	expect(docker.calls.flat()).not.toContain("--force");
});

test("a failed docker image rm is reported, not thrown", async () => {
	const docker = fakeDocker({ images: [img("old", "x1")], rmCode: 1 });
	const d = deps(docker.run);
	const [c] = await dockerImage.find(d);
	expect(await dockerImage.act(c!, d)).toEqual({ ok: false, method: "docker_rmi", error: "conflict" });
});

test("no docker on PATH, docker info failing, or a checkout install yields no candidates", async () => {
	const missing = fakeDocker({ images: [img("old", "x1")], missing: true });
	expect(await dockerImage.find(deps(missing.run))).toEqual([]);
	expect(await dockerBuildCache.find(deps(missing.run))).toEqual([]);
	const down = fakeDocker({ images: [img("old", "x1")], info: 1 });
	expect(await dockerImage.find(deps(down.run))).toEqual([]);
	expect(await dockerBuildCache.find(deps(down.run))).toEqual([]);
	const checkout = fakeDocker({ images: [img("old", "x1")], df: JSON.stringify({ Type: "Build Cache", Size: "2GB" }) });
	expect(await dockerImage.find(deps(checkout.run, "checkout"))).toEqual([]);
	expect(await dockerBuildCache.find(deps(checkout.run, "checkout"))).toEqual([]);
	expect(checkout.calls).toEqual([]);
});

test("build cache is listed with its size and always kept", async () => {
	const df = [JSON.stringify({ Type: "Images", Size: "9GB" }), JSON.stringify({ Type: "Build Cache", Size: "2.5GB", Reclaimable: "1GB" })].join("\n");
	const docker = fakeDocker({ images: [], df });
	const d = deps(docker.run);
	const found = await dockerBuildCache.find(d);
	expect(found).toEqual([{ id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", reason: "shared_build_cache", ageMs: null, bytes: 2.5 * 1000 ** 3 }]);
	expect(await dockerBuildCache.judge(found[0]!, d)).toEqual({ kind: "keep", why: "shared_with_other_projects" });
	expect(docker.calls).toContainEqual(["system", "df", "--format", "{{json .}}"]);
	expect(dockerBuildCache.reversibility).toBe("irreversible");
	expect(dockerImage.reversibility).toBe("irreversible");
	expect([dockerImage.confirmation, dockerBuildCache.confirmation]).toEqual(["operator", "operator"]);
	expect([...dockerImage.triggers]).toEqual(["web_open", "doctor"]);
});

test("build cache act never calls docker", async () => {
	const docker = fakeDocker({ images: [] });
	const c = { id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", reason: "shared_build_cache", ageMs: null, bytes: 1 };
	expect(await dockerBuildCache.act(c, deps(docker.run))).toEqual({ ok: false, method: "docker_rmi", error: "info_only" });
	expect(docker.calls).toEqual([]);
});

test("through the engine: selected build cache is kept, selected old image is removed, nothing acts on scan", async () => {
	const df = JSON.stringify({ Type: "Build Cache", Size: "3GB" });
	const docker = fakeDocker({ images: [img("dev", "aaa"), img("old", "x1")], df });
	const d = deps(docker.run);
	const audit = memoryAudit();
	const hk = createHousekeeping({ collectors: [bind(dockerImage, d), bind(dockerBuildCache, d)], audit, now: () => NOW });
	await hk.scan("web_open");
	expect(docker.calls.filter((a) => a[0] === "image")).toEqual([]);
	const result = await hk.clean({ ids: ["docker-build-cache", "docker-image:old"], collectors: ["docker-build-cache"] }, "operator");
	expect(result.kept).toEqual([{ id: "docker-build-cache", why: "shared_with_other_projects" }]);
	expect(result.cleaned.map((c) => c.id)).toEqual(["docker-image:old"]);
	expect(docker.calls.filter((a) => a[0] === "image")).toEqual([["image", "rm", "zigmini-gateway:old"]]);
	expect(audit.lines.map((l) => [l.collector, l.method, l.ok])).toEqual([["docker-image", "docker_rmi", true]]);
});

test("parseDockerSize reads docker's human sizes", () => {
	expect(parseDockerSize("0B")).toBe(0);
	expect(parseDockerSize("512kB")).toBe(512_000);
	expect(parseDockerSize("1.5GB")).toBe(1_500_000_000);
	expect(parseDockerSize("20MB")).toBe(20_000_000);
	expect(parseDockerSize("nonsense")).toBeNull();
});
