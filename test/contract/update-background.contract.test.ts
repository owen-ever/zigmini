import { expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { scenario, until } from "./update-background.harness.ts";

// Bug 704: a work ends its turn while a background command and a detached eval cell still run (or only a watch), or is in the middle of
// a model answer, when an update moves it to a new engine. The work must go on by itself, told what happened to its background
// work, with every tool call it runs in its session file, and its report must be accepted.

const FAILED_REPORT = /work_http_|unknown_session/;

test("background work of an ended turn survives an update, and the work goes on by itself", () => scenario({
	instructions: (probe) => `fixture:background:${probe}`, foregroundSeconds: 3,
}, async (s) => {
	const { h, probe, file, ticks, entries, said, resumes, outcome } = s;
	await until("the work ended its turn and waits for its background work", [h.sessionDir], () => said("ZGW_BG_WAITING") || undefined, 60_000);
	expect([ticks("command.ticks") > 0, ticks("cell.ticks") > 0, file("command.done"), file("cell.done")]).toEqual([true, true, undefined, undefined]);
	// As in the incident: the turn that a notice of the cell starts is still being prepared when the session closes.
	writeFileSync(join(probe, "hold-turn-start"), "");
	const update = s.update();
	await update.draining;
	const waited = resumes();
	writeFileSync(join(probe, "release-cell"), "");
	const cellEnded = await outcome(until("the cell reached its end on the old engine", [probe], () => file("cell.done"), 15_000));
	const moved = await outcome(until("the work opened on the new engine", [h.sessionDir], () => resumes() === 1 || undefined, 60_000));
	rmSync(join(probe, "hold-turn-start"));
	writeFileSync(join(probe, "release-command"), "");
	const result = await update.done;
	const alone = await outcome(until("the work went on by itself", [h.sessionDir], () => said("ZGW_BG_WENT_ON_") || undefined, 60_000));
	const heard = (text: string) => entries().filter((entry) => entry.type === "custom_message" && JSON.stringify(entry).includes(text)).length;
	const cell = await outcome(until("the cell's result reached the work", [h.sessionDir], () => heard("BG_CELL_ENDED") > 0 || undefined, 60_000));
	const command = await outcome(until("the command's end reached the work", [h.sessionDir], () => heard("senpi-terminal:notification") > 0 && heard("bash_1") > 0 || undefined, 60_000));
	const reports = entries().filter((entry) => entry.message?.role === "toolResult" && entry.message.toolCallId?.startsWith("bg_report_")).map((entry) => JSON.stringify(entry.message!.content));
	console.log(`BG704_EVIDENCE ${JSON.stringify({ waited, cellEnded, moved, result, alone, cell, command, done: file("command.done"), cut: heard("was cut when"), state: (await s.workItem())?.state,
		notices: entries().filter((entry) => entry.type === "custom_message" && JSON.stringify(entry).includes("bash_1")).map((entry) => JSON.stringify(entry).slice(0, 400)) })}`);
	expect({ waited, cellEnded, moved, result, alone, cell, command, done: file("command.done"), cut: heard("was cut when"), reported: reports.length > 0, refused: reports.some((text) => FAILED_REPORT.test(text)) })
		.toEqual({ waited: 0, cellEnded: "yes", moved: "yes", result: "promoted", alone: "yes", cell: "yes", command: "yes", done: "ended\n", cut: 0, reported: true, refused: false });
	// One command ran from its first tick to its last: nothing started it again.
	const seen = file("command.ticks")!.trim().split("\n").map(Number);
	expect(seen).toEqual(seen.map((_, index) => index + 1));
}), 600_000);

test("a turn that the overlap deadline ends goes on on the new engine, told what was cut", () => scenario({ instructions: () => "fixture:hold:bg-cut" }, async (s) => {
	const { h, entries, outcome, control } = s;
	expect((await control("entered", "bg-cut")).ok).toBe(true);
	const update = s.update();
	await update.draining;
	const before = entries().length;
	await s.terminate();
	const result = await update.done;
	await control("release", "bg-cut");
	const alone = await outcome(until("the cut work answered on the new engine", [h.sessionDir],
		() => entries().slice(before).some((entry) => entry.message?.role === "assistant" && entry.message.stopReason === "stop") || undefined, 30_000));
	const told = entries().slice(before).filter((entry) => entry.message?.role === "user" && JSON.stringify(entry.message.content).includes("update_cut")).length;
	expect({ result, alone, told }).toEqual({ result: "promoted", alone: "yes", told: 1 });
}), 600_000);

test("a work that only watches opens on the new engine at once, and its watch starts again and wakes it", () => scenario({
	instructions: (probe) => `fixture:watch:${probe}`,
}, async (s) => {
	const { h, probe, ticks, said, resumes, outcome } = s;
	await until("the work ended its turn and only watches", [h.sessionDir, probe], () => said("ZGW_BG_WAITING") && ticks("watch.starts") === 1 || undefined, 60_000);
	const result = await s.update().done;
	const reopened = await outcome(until("the work's session opened on the new engine", [h.sessionDir], () => resumes() === 1 || undefined, 30_000));
	const watching = await outcome(until("the watch started again", [probe], () => ticks("watch.starts") === 2 || undefined, 30_000));
	writeFileSync(join(probe, "release-watch"), "");
	const alone = await outcome(until("the work went on by itself", [h.sessionDir], () => said("ZGW_BG_WENT_ON_") || undefined, 30_000));
	expect({ result, reopened, watching, alone }).toEqual({ result: "promoted", reopened: "yes", watching: "yes", alone: "yes" });
}), 600_000);
