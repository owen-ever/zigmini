import { agentCollaborationCleanup, type AgentCollaborationCleanupDeps } from "./collectors/agent-collaboration.ts";
import { agentDrafts } from "./collectors/agent-drafts.ts";
import { agentFileTrash } from "./collectors/agent-file-trash.ts";
import { agentTrash } from "./collectors/agent-trash.ts";
import { attachmentCleanup, type AttachmentCleanupDeps } from "./collectors/attachment-cleanup.ts";
import { dbBackup } from "./collectors/db-backup.ts";
import { dockerBuildCache } from "./collectors/docker-build-cache.ts";
import { type DockerDeps, dockerImage } from "./collectors/docker-image.ts";
import { omoVersion } from "./collectors/omo-version.ts";
import { type OrphanDeps, orphanTestProcess } from "./collectors/orphan-test-process.ts";
import { reconcileWork, type ReconcileWorkDeps } from "./collectors/reconcile-work.ts";
import { rpcDaemon } from "./collectors/rpc-daemon.ts";
import type { GcCollector, GcContext } from "./collectors/shared.ts";
import { tempDir } from "./collectors/temp-dir.ts";
import { updateFile } from "./collectors/update-file.ts";
import { workWorktree, worktree, type WorktreeDeps, type WorkWorktreeDeps } from "./collectors/worktree.ts";
import type { BoundCollector, Collector } from "./types.ts";

export function bind<D>(collector: Collector<D>, deps: D): BoundCollector {
	return {
		name: collector.name,
		role: collector.role,
		triggers: collector.triggers,
		confirmation: collector.confirmation,
		reversibility: collector.reversibility,
		...(collector.auditKeeps ? { auditKeeps: true } : {}),
		find: () => collector.find(deps),
		judge: (c) => collector.judge(c, deps),
		act: (c) => collector.act(c, deps),
	};
}

/**
 * The six kinds of improvement 66, in the order the old /api/gc report lists them (src/gc.ts runs these too), then the
 * later file kinds that the old report lists too.
 */
export const GC_COLLECTORS: readonly GcCollector[] = [dbBackup, agentTrash, omoVersion, updateFile, tempDir, rpcDaemon, agentFileTrash, agentDrafts];

export interface RegistryDeps {
	readonly gc: GcContext;
	readonly orphan: OrphanDeps;
	readonly worktree: WorktreeDeps;
	readonly workWorktree?: WorkWorktreeDeps;
	readonly docker: DockerDeps;
	readonly reconcile: ReconcileWorkDeps;
	readonly attachments?: AttachmentCleanupDeps;
	readonly collaboration?: AgentCollaborationCleanupDeps;
}

/**
 * Every registered collector, in report order: the six ported kinds first (the old /api/gc order), then the later ones
 * appended. Adding a target = one collector file + one line here.
 */
export function registry(deps: RegistryDeps): BoundCollector[] {
	return [
		...GC_COLLECTORS.map((c) => bind(c, deps.gc)),
		bind(orphanTestProcess, deps.orphan),
		bind(worktree, deps.worktree),
		...(deps.workWorktree ? [bind(workWorktree, deps.workWorktree)] : []),
		bind(dockerImage, deps.docker),
		bind(dockerBuildCache, deps.docker),
		bind(reconcileWork, deps.reconcile),
		...(deps.attachments ? [bind(attachmentCleanup, deps.attachments)] : []),
		...(deps.collaboration ? [bind(agentCollaborationCleanup, deps.collaboration)] : []),
	];
}
