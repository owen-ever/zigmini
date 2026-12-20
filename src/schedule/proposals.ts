import { createHash } from "node:crypto";
import {
	say, SCHEDULE_PROPOSAL_FIELDS, SCHEDULE_PROPOSAL_KIND, SCHEDULE_PROPOSAL_RULE, SCHEDULE_PROPOSAL_TITLE, SCHEDULE_PROPOSAL_WARNING,
	SCHEDULE_PROPOSAL_WEEKDAYS,
} from "../server-text.ts";
import type { Decision, Store } from "../store.ts";
import { validateScheduleInput, type ScheduleFields } from "./api.ts";
import { validateRule, type ScheduleRule } from "./run-time.ts";
import type { ScheduledRun, SecretFindingCount } from "./run-types.ts";

/**
 * Improvement 477 todo 8 (IS-6): main never changes a schedule itself. `zgw_schedule_propose` stores a proposal and opens a
 * confirm card; only the owner's approval on that card applies it, once (Store.answerScheduledRunProposal).
 */

export const SCHEDULE_PROPOSAL_PURPOSE = "scheduled_run_proposal";

export type ProposalAction = "create" | "update" | "delete" | "enable" | "disable";
const ACTIONS: readonly ProposalAction[] = ["create", "update", "delete", "enable", "disable"];

/**
 * What the card asks; `fields` is the whole schedule after a create or update. `timeZone` is the zone the rule was checked in,
 * so the approval checks a `once` time the same way.
 */
export type ScheduleProposal =
	| { readonly action: "create"; readonly scheduleId: null; readonly expectedRevision: null; readonly fields: ScheduleFields; readonly timeZone: string }
	| { readonly action: "update"; readonly scheduleId: string; readonly expectedRevision: number; readonly fields: ScheduleFields; readonly timeZone: string }
	| { readonly action: "delete" | "enable" | "disable"; readonly scheduleId: string; readonly expectedRevision: number; readonly fields: null; readonly timeZone: string };

export type ProposalState = "open" | "applied" | "rejected" | "conflict";

export interface StoredProposal {
	readonly decisionId: string;
	readonly proposal: ScheduleProposal;
	readonly digest: string;
	readonly state: ProposalState;
	/**
	 * Why a proposal ended: in conflict, revision_conflict, once_in_past, schedule_not_found, schedule_limit or digest_mismatch;
	 * rejected because its card was deleted from the inbox, dismissed.
	 */
	readonly reason: string | null;
	/** The schedule the proposal names, or the one an applied create made. */
	readonly scheduleId: string | null;
	readonly createdAt: string;
	readonly updatedAt: string;
}

export class ScheduleProposalError extends Error {
	constructor(readonly code: string, readonly status: number, readonly findings?: readonly SecretFindingCount[]) {
		super(code);
	}
}

export function proposalDigest(proposal: ScheduleProposal): string {
	return createHash("sha256").update(JSON.stringify(proposal)).digest("hex");
}

export interface ScheduleProposalDeps {
	readonly store: Pick<Store, "getScheduledRun" | "createScheduledRunProposal" | "listedScheduledRunProposals">;
	readonly timeZone: string;
	/** config.omoCwd: an empty cwd means this folder, as in the settings API. */
	readonly defaultCwd: string;
	readonly clock: () => number;
	/** The settings API's GET answer (todo 7), so main reads the same list the web shows. */
	readonly listSchedules: () => Promise<unknown>;
}

export interface ProposalSource {
	readonly conv: string;
	readonly requestKey: string;
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fence(content: string): string {
	const longest = Math.max(0, ...[...content.matchAll(/`+/g)].map((match) => match[0].length));
	return "`".repeat(Math.max(3, longest + 1));
}

function ruleText(rule: ScheduleRule): string {
	switch (rule.kind) {
		case "once":
			return say(SCHEDULE_PROPOSAL_RULE.once, { date: rule.date, time: rule.time });
		case "daily":
			return say(SCHEDULE_PROPOSAL_RULE.daily, { time: rule.time });
		case "weekly": {
			const names = say(SCHEDULE_PROPOSAL_WEEKDAYS).split(",");
			return say(SCHEDULE_PROPOSAL_RULE.weekly, { days: rule.days.map((day) => names[day]).join(", "), time: rule.time });
		}
	}
}

function cardDetail(action: ProposalAction, schedule: ScheduleFields, timeZone: string): string {
	const line = (key: keyof typeof SCHEDULE_PROPOSAL_FIELDS, value: string | number) => `- ${say(SCHEDULE_PROPOSAL_FIELDS[key], { value, zone: timeZone })}`;
	const marks = fence(schedule.content);
	// The warning leads: the web inbox shows the detail in a short scroll box and the app clips it to a few lines, so a
	// warning after the script could be approved unseen (inbox QA, improvement 477).
	const runs = action === "create" || action === "update" || action === "enable";
	const lines = [
		...(runs ? [say(SCHEDULE_PROPOSAL_WARNING[schedule.contentKind]), ""] : []),
		line("name", schedule.name),
		line("rule", ruleText(schedule.rule)),
		line("kind", say(SCHEDULE_PROPOSAL_KIND[schedule.contentKind])),
		line("cwd", schedule.cwd),
		...(schedule.contentKind === "script" ? [line("scriptTimeout", schedule.scriptTimeoutS)] : []),
		line("workLimit", schedule.workLimitMin),
		"",
		`${marks}${schedule.contentKind === "script" ? "sh" : "text"}`,
		schedule.content.replace(/\n$/, ""),
		marks,
	];
	return lines.join("\n");
}

function scheduleFields(run: ScheduledRun): ScheduleFields {
	return { name: run.name, rule: run.rule, contentKind: run.contentKind, content: run.content, cwd: run.cwd,
		scriptTimeoutS: run.scriptTimeoutS, workLimitMin: run.workLimitMin, enabled: run.enabled };
}

export class ScheduleProposals {
	constructor(private readonly deps: ScheduleProposalDeps) {}

	/** zgw_schedule_list: the web's list plus the proposals main can still act on (open ones and conflicts). */
	async list(): Promise<unknown> {
		const listed = await this.deps.listSchedules();
		const proposals = this.deps.store.listedScheduledRunProposals().map((stored) => ({
			decisionId: stored.decisionId, state: stored.state, reason: stored.reason, action: stored.proposal.action, scheduleId: stored.scheduleId,
			name: stored.proposal.fields?.name ?? null, expectedRevision: stored.proposal.expectedRevision, createdAt: stored.createdAt,
		}));
		return { ...(record(listed) ? listed : {}), proposals };
	}

	/** zgw_schedule_propose: checks the proposal like the web form and opens its confirm card; nothing is applied here. */
	propose(source: ProposalSource, payload: Record<string, unknown>): { decision_id: string; state: ProposalState } {
		const proposal = this.parse(payload);
		const current = proposal.scheduleId === null ? null : this.deps.store.getScheduledRun(proposal.scheduleId);
		const shown = proposal.fields ?? (current ? scheduleFields(current) : null);
		if (!shown) throw new ScheduleProposalError("not_found", 404);
		const digest = proposalDigest(proposal);
		const decision: Decision = this.deps.store.createScheduledRunProposal({
			ownerConv: source.conv, sourceRequestId: `schedule-proposal:${source.requestKey}`, proposal, digest,
			payload: { purpose: SCHEDULE_PROPOSAL_PURPOSE, proposalDigest: digest, title: say(SCHEDULE_PROPOSAL_TITLE[proposal.action]),
				detail: cardDetail(proposal.action, shown, this.deps.timeZone) },
		});
		return { decision_id: decision.id, state: "open" };
	}

	private check(input: unknown): ScheduleFields {
		const check = validateScheduleInput(input, this.deps.clock(), this.deps.timeZone, { omoCwd: this.deps.defaultCwd });
		if (!check.ok) throw new ScheduleProposalError(check.code, 400, check.findings);
		return check.value;
	}

	private parse(payload: Record<string, unknown>): ScheduleProposal {
		const action = ACTIONS.find((known) => known === payload.action);
		if (!action) throw new ScheduleProposalError("invalid_proposal", 400);
		const timeZone = this.deps.timeZone;
		if (action === "create") {
			if (!record(payload.fields)) throw new ScheduleProposalError("invalid_proposal", 400);
			return { action, scheduleId: null, expectedRevision: null, fields: this.check(payload.fields), timeZone };
		}
		const { scheduleId, expectedRevision } = payload;
		if (typeof scheduleId !== "string" || typeof expectedRevision !== "number" || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
			throw new ScheduleProposalError("invalid_proposal", 400);
		}
		const run = this.deps.store.getScheduledRun(scheduleId);
		if (!run) throw new ScheduleProposalError("not_found", 404);
		if (run.revision !== expectedRevision) throw new ScheduleProposalError("revision_conflict", 409);
		if (action === "update") {
			if (!record(payload.fields)) throw new ScheduleProposalError("invalid_proposal", 400);
			return { action, scheduleId, expectedRevision, fields: this.check({ ...scheduleFields(run), ...payload.fields }), timeZone };
		}
		if (action === "enable") {
			const rule = validateRule(run.rule, this.deps.clock(), timeZone);
			if (!rule.ok) throw new ScheduleProposalError(rule.code, 400);
		}
		return { action, scheduleId, expectedRevision, fields: null, timeZone };
	}
}
