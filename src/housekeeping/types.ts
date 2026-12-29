export type Role = "reconcile" | "gc";
export type Trigger = "start" | "update_end" | "web_open" | "doctor" | "work_event" | "daemon_look";
export type Confirmation = "auto" | "operator" | "operator_via_main";
export type Reversibility = "trash" | "state_reopen" | "process_none" | "irreversible";
export interface Candidate { id: string; collector: string; target: string; reason: string; ageMs: number | null; bytes: number | null; details?: Record<string, unknown> }
export type Verdict = { kind: "keep"; why: string } | { kind: "act"; why: string; evidence: Record<string, unknown> } | { kind: "confirm"; why: string; evidence: Record<string, unknown> };
export interface ActResult { ok: boolean; method: "trash" | "deleted" | "sigterm" | "state" | "docker_rmi" | "git_prune" | "git_worktree_remove"; error?: string; why?: string }
export interface Collector<D> {
	readonly name: string;
	readonly role: Role;
	readonly triggers: readonly Trigger[];
	readonly confirmation: Confirmation;
	readonly reversibility: Reversibility;
	/** An automatic collector whose keep verdicts go to the audit log too, one line each time an item's reason changes. */
	readonly auditKeeps?: boolean;
	/** Read only. */
	find(deps: D): Promise<Candidate[]>;
	/** Safety rules; any unreadable input -> keep. Runs right after `find`, once per candidate, so it must not build the list again. */
	judge(c: Candidate, deps: D): Promise<Verdict>;
	/** Answers ok:false with the error `kept:<why>` when the rule no longer holds for the item; a clean then reports it as kept. */
	act(c: Candidate, deps: D): Promise<ActResult>;
}

/** A collector with its dependencies applied, as the engine runs it. */
export interface BoundCollector {
	readonly name: string;
	readonly role: Role;
	readonly triggers: readonly Trigger[];
	readonly confirmation: Confirmation;
	readonly reversibility: Reversibility;
	readonly auditKeeps?: boolean;
	find(): Promise<Candidate[]>;
	judge(c: Candidate): Promise<Verdict>;
	act(c: Candidate): Promise<ActResult>;
}
