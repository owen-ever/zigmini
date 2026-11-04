import type { Collector } from "../types.ts";
import { type DockerDeps, dockerUsable, jsonLines, parseDockerSize } from "./docker-image.ts";

/** Info only: the build cache is shared with other projects, so its size is shown and it is never acted on. */
export const dockerBuildCache: Collector<DockerDeps> = {
	name: "docker-build-cache",
	role: "gc",
	triggers: ["web_open", "doctor"],
	confirmation: "operator",
	reversibility: "irreversible",

	async find(deps) {
		if (!(await dockerUsable(deps))) return [];
		const out = await deps.run(["system", "df", "--format", "{{json .}}"]);
		if (!out || out.code !== 0) return [];
		const row = jsonLines(out.stdout).find((r) => r.Type === "Build Cache");
		if (!row) return [];
		const bytes = typeof row.Size === "string" ? parseDockerSize(row.Size) : null;
		return [{ id: "docker-build-cache", collector: "docker-build-cache", target: "docker build cache", reason: "shared_build_cache", ageMs: null, bytes }];
	},

	async judge() {
		return { kind: "keep", why: "shared_with_other_projects" };
	},

	async act() {
		return { ok: false, method: "docker_rmi", error: "info_only" };
	},
};
