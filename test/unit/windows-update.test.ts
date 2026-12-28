import { expect, spyOn, test } from "bun:test";
import * as drain from "../../src/engine/drain-request.ts";
import * as stop from "../../src/engine/windows-stop.ts";
import * as omo from "../../src/engine/omo-ai.ts";
import * as resource from "../../src/runtime/resource-sample.ts";
import * as trash from "../../src/housekeeping/trash.ts";
import * as handoff from "../../src/update/handoff.ts";
import * as gc from "../../host/omo-bridge/rpc-host-gc.ts";
import { GUARDS } from "./windows-update.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** These use a unix socket file, or a Mac file seen as a Windows path, so they run on a Mac only. */
const MAC_HOST = new Set([
	"the-control-connection-is-answered-before-the-drain-is-requested",
	"a-drain-is-requested-without-a-control-connection-and-a-failed-request-is-reported",
	"terminate-aborts-every-open-session-over-the-early-connection-and-lets-the-engine-end-by-itself",
	"a-refused-abort-does-not-stop-the-others-or-the-next-round",
	"only-an-engine-still-alive-after-the-deadline-is-ended-with-its-tree-and-once",
	"a-failed-recycle-keeps-the-file-and-never-deletes-for-good",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`windows update: ${guard.name}`, () => guard.run({ stop, drain, omo, resource, trash, handoff, gc }));

test("windows update: a refused process list ends the engine cleanup with an error, so its callers read it as unknown", async () => {
	const printed = spyOn(console, "error").mockImplementation(() => {});
	const listed = spyOn(console, "log").mockImplementation(() => {});
	try {
		for (const args of [["list", "--json"], ["list"], ["stop"]]) expect(await gc.main(args, "win32", () => ({ exitCode: 1, out: "" }))).toBe(1);
		expect(printed).toHaveBeenCalledTimes(3);
		expect(listed).not.toHaveBeenCalled();
		expect(await gc.main(["list", "--json"], "win32", () => ({ exitCode: 0, out: "" }))).toBe(0);
		expect(listed.mock.calls).toEqual([["[]"]]);
	} finally { printed.mockRestore(); listed.mockRestore(); }
});
