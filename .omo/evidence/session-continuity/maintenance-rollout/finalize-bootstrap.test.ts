import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recovery, TARGET } from "./cutover.ts";
import {
	assertFinalizationOperator,
	assertPriorRunAdmission,
	createFinalizationEvidenceDirectory,
	readPlistFile,
	savedSnapshot,
} from "./finalize-bootstrap.ts";

test("keeps the raw history header but excludes it from RPC entry comparisons", () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-finalize-snapshot-"));
	try {
		const entries = [
			{ type: "model_change", id: "entry-model" },
			{ type: "custom", customType: "senpi.todo-state", data: { schema: "v2", phases: [] } },
		];
		const raw = [{ type: "session", id: TARGET.uuid }, ...entries].map(entry => JSON.stringify(entry)).join("\n") + "\n";
		writeFileSync(join(root, "protected-before.json"), JSON.stringify({ handle: "rpc-1", state: {}, entries }, null, 2));
		writeFileSync(join(root, "parent-before.jsonl"), raw);
		writeFileSync(join(root, "goal-before.json"), "{}");
		const restored = savedSnapshot(root);
		expect(restored.entries).toEqual(entries);
		expect(restored.sessionBytes.toString()).toBe(raw);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("reads original service backups as XML plists rather than JSON", async () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-finalize-plist-"));
	try {
		const file = join(root, "service.before.plist");
		writeFileSync(file, '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>owned.fixture</string><key>RunAtLoad</key><true/></dict></plist>');
		expect(await readPlistFile(file)).toEqual({ Label: "owned.fixture", RunAtLoad: true });
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

const journal = [
	{ at: "2026-10-01T08:18:36.933Z", stage: "backed-up", data: { backup: "/data/backups/continuity-20261001-d.sqlite" } },
	{ at: "2026-10-01T08:18:37.680Z", stage: "gateway-stop-attempted" },
	{ at: "2026-10-01T08:18:38.520Z", stage: "native-drain-attempted" },
	{ at: "2026-10-01T08:18:39.035Z", stage: "native-exited", data: { pid: 40959, barrier: "NOTE_EXIT" } },
	{ at: "2026-10-01T08:18:39.057Z", stage: "bridge-owner-retirement-attempted", data: { service: "gui/501/com.zigmini.omo-bridge" } },
	{ at: "2026-10-01T08:18:39.066Z", stage: "bridge-stop-attempted" },
	{ at: "2026-10-01T08:18:39.138Z", stage: "bridge-owner-retired", data: { service: "gui/501/com.zigmini.omo-bridge" } },
	{ at: "2026-10-01T08:18:39.289Z", stage: "start-attempted" },
] as const;
const hold = {
	stage: "start-attempted",
	reason: {
		name: "Hold",
		message: "HOLD: bootstrap_ownership_unproved",
		detail: {
			version: 1,
			status: "unknown",
			reason: "native_wake_ownership",
			sessionPath: TARGET.session,
			sessionId: TARGET.uuid,
		},
	},
	recovery: recovery("start-attempted"),
	automaticRetry: false,
} as const;
const journalText = (entries: readonly unknown[]): string =>
	`${entries.map(entry => JSON.stringify(entry)).join("\n")}\n`;

test("admits only the exact held start-attempted phase", () => {
	expect(() => assertPriorRunAdmission(journalText(journal), hold, false)).not.toThrow();
});

test.each([
	{ name: "resume marker", entries: journal, held: hold, marker: true },
	{ name: "later phase", entries: [...journal, { at: "later", stage: "resume-attempted" }], held: hold, marker: false },
	{ name: "different HOLD", entries: journal, held: { ...hold, stage: "guard-proved" }, marker: false },
	{
		name: "weakened ownership reason",
		entries: journal,
		held: { ...hold, reason: { ...hold.reason, detail: { ...hold.reason.detail, reason: "unfinished_goal" } } },
		marker: false,
	},
])("rejects $name at the no-replay admission boundary", ({ entries, held, marker }) => {
	expect(() => assertPriorRunAdmission(journalText(entries), held, marker)).toThrow();
});

test("creates one exclusive evidence journal and refuses replay", () => {
	const root = mkdtempSync(join(tmpdir(), "zgw-finalize-boundary-"));
	try {
		const directory = createFinalizationEvidenceDirectory(root, "owned-run");
		const entries = readFileSync(join(directory, "journal.jsonl"), "utf8").trimEnd().split("\n");
		expect(entries).toHaveLength(1);
		expect(JSON.parse(entries[0] ?? "")).toMatchObject({ stage: "preflight" });
		expect(() => createFinalizationEvidenceDirectory(root, "owned-run")).toThrow();
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test("requires the effective finalizer job without KeepAlive", () => {
	const args = ["/opt/homebrew/bin/bun", "/owned/finalize-bootstrap.ts", "execute", "owned-run"];
	const report = `gui/501/com.zigmini.continuity-finalize = {
	type = LaunchAgent
	state = running
	arguments = {
${args.map(argument => `\t\t${argument}`).join("\n")}
	}
	pid = 23456
	properties = abandon process group | inferred program
}`;
	expect(() => assertFinalizationOperator(report, 23456, args)).not.toThrow();
	expect(() => assertFinalizationOperator(report.replace("inferred program", "keepalive"), 23456, args)).toThrow();
	expect(() => assertFinalizationOperator(report.replace("pid = 23456", "pid = 34567"), 23456, args)).toThrow();
});
