/**
 * Agent isolation todo 19 (plan C4, GAP-5): the skill workspace a registered agent's skills run in.
 *
 * The host issues one workspace binding per definition application that binds at least one skill: a run id the session keeps
 * (recorded as the session entry WORKSPACE_ENTRY with the applied skill manifest digest, so a resumed session with the same manifest
 * gets the same folder back) and real folders `outputs/.skill-workspaces/<runId>/.omo/{plans,drafts,evidence,ulw-research}` made by the
 * descriptor core without following a link. An ordinary agent's folder is under its knowledge folder; a collaboration recipient's is
 * the same logical path under its request-private outputs, never the public ones. Script launches start in it (agent-execution.ts),
 * the plan gate and the reviewer read the files written there, and only the existing file and publication adapters move bytes out.
 *
 * The write rule below only narrows: outside `outputs/.skill-workspaces/` nothing changes, inside it only the current binding's
 * artifact areas take files.
 */
import { randomUUID } from "node:crypto";
import { AgentContentFiles } from "../../src/agent/file-core.ts";

export const SKILL_WORKSPACES = ".skill-workspaces";
export const WORKSPACE_ENTRY = "zgw.skill_workspace";
/** The artifact areas of a workspace; plans and drafts take markdown files only (the ulw-plan write boundary). */
export const WORKSPACE_AREAS = ["plans", "drafts", "evidence", "ulw-research"] as const;
const MARKDOWN_AREAS: ReadonlySet<string> = new Set(["plans", "drafts"]);
export const WORKSPACE_REASONS = {
	unbound: "agent_skill_workspace_unbound: This session has no skill workspace; skill artifacts are written only inside an issued one.",
	changed: "agent_skill_workspace_changed: The applied skills changed since this workspace was issued; it is closed for this session.",
	foreign: "agent_skill_workspace_foreign: Write only inside this session's own skill workspace.",
	artifact: "agent_skill_workspace_artifact_only: A skill workspace takes files only under .omo/plans, .omo/drafts (markdown), .omo/evidence or .omo/ulw-research.",
	unsafe: "agent_skill_workspace_unsafe",
} as const;

/** The binding of one session application: bound (usable), changed (its manifest no longer matches) or unbound (no skill bound). */
export type WorkspaceBinding =
	| { readonly state: "bound"; readonly runId: string; readonly manifest: string }
	| { readonly state: "changed"; readonly runId: string; readonly manifest: string }
	| { readonly state: "unbound" };
export const UNBOUND: WorkspaceBinding = { state: "unbound" };

const RUN_ID = /^[a-f0-9-]{36}$/;
type Entry = { readonly type: string; readonly customType?: string; readonly data?: unknown };
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The binding a session application gets for the applied manifest `manifest`: the latest recorded binding of the session when its
 * manifest is the same (a resume), changed when it differs, else a new run id (`fresh` says the caller must record it).
 */
export function resolveWorkspace(entries: readonly Entry[], manifest: string, newId: () => string = randomUUID):
	{ readonly binding: Exclude<WorkspaceBinding, { readonly state: "unbound" }>; readonly fresh: boolean } {
	const recorded = entries.filter((entry) => entry.type === "custom" && entry.customType === WORKSPACE_ENTRY).map((entry) => entry.data).at(-1);
	if (record(recorded) && typeof recorded.runId === "string" && RUN_ID.test(recorded.runId) && typeof recorded.manifest === "string") {
		return { binding: { state: recorded.manifest === manifest ? "bound" : "changed", runId: recorded.runId, manifest: recorded.manifest }, fresh: false };
	}
	return { binding: { state: "bound", runId: newId(), manifest }, fresh: true };
}

/** The workspace's path parts below the folder that holds outputs/ (the knowledge folder or a request-private root). */
export const workspaceParts = (runId: string): readonly string[] => ["outputs", SKILL_WORKSPACES, runId];
export const workspacePath = (runId: string): string => workspaceParts(runId).join("/");

/**
 * Why a write to `parts` (path parts below the folder that holds outputs/) is refused by the workspace rule, or undefined. Only paths
 * under outputs/.skill-workspaces/ are judged.
 */
export function workspaceWriteDenial(parts: readonly string[], binding: WorkspaceBinding): string | undefined {
	if (parts[0] !== "outputs" || parts[1] !== SKILL_WORKSPACES) return undefined;
	if (binding.state === "unbound") return WORKSPACE_REASONS.unbound;
	if (binding.state === "changed") return WORKSPACE_REASONS.changed;
	if (parts[2] !== binding.runId) return WORKSPACE_REASONS.foreign;
	const area = parts[4] ?? "";
	if (parts[3] !== ".omo" || !(WORKSPACE_AREAS as readonly string[]).includes(area) || parts.length < 6) return WORKSPACE_REASONS.artifact;
	return MARKDOWN_AREAS.has(area) && !(parts.at(-1) ?? "").toLowerCase().endsWith(".md") ? WORKSPACE_REASONS.artifact : undefined;
}

/**
 * Creates the workspace's real folders under `root` at `base` (the parts from root to the folder that holds outputs/). Every existing
 * component is opened without following a link, so a link planted anywhere on the way refuses the binding instead of being used.
 */
export function makeWorkspace(root: string, base: readonly string[], runId: string): void {
	using core = new AgentContentFiles(root);
	for (const area of WORKSPACE_AREAS) core.mkdir([...base, ...workspaceParts(runId), ".omo", area]);
}
