import { expect, test } from "bun:test";
import { bridgeOwner, BridgeOwnerError } from "./bridge-owner.ts";

const root = "/Users/janos/Developer/zigmini-gateway";
const report = `gui/501/com.zigmini.omo-bridge = {
	type = Submitted
	state = running
	program = /usr/bin/env
	arguments = {
		/usr/bin/env
		PATH=/owned/bin:/usr/bin:/bin
		HOME=/Users/janos
		/opt/homebrew/bin/bun
		${root}/host/omo-bridge/bridge.ts
	}
	stdout path = /owned/bridge.log
	stderr path = /owned/bridge.log
	inherited environment = {
		SSH_AUTH_SOCK => /owned/ssh.sock
	}
	default environment = {
		PATH => /usr/bin:/bin:/usr/sbin:/sbin
	}
	environment = {
		OSLogRateLimit => 64
		XPC_SERVICE_NAME => com.zigmini.omo-bridge
	}
	minimum runtime = 10
	exit timeout = 5
	pid = 12345
	properties = keepalive | inferred program
}`;

test("binds the Submitted restart owner and its lifecycle configuration to the bridge PID", () => {
	// Given / When
	const owner = bridgeOwner(report, 12345, root);
	// Then
	expect(owner.pid).toBe(12345);
	expect(owner.service).toBe("gui/501/com.zigmini.omo-bridge");
	expect(owner.properties).toEqual(["inferred program", "keepalive"]);
	expect(owner.exitTimeout).toBe("5");
	expect(owner.args.at(-1)).toBe(`${root}/host/omo-bridge/bridge.ts`);
});

test.each([
	["gui/501/", "user/501/"],
	["type = Submitted", "type = LaunchAgent"],
	["state = running", "state = not running"],
	["pid = 12345", "pid = 67890"],
	["keepalive | inferred program", "inferred program"],
	["HOME=/Users/janos", "HOME=/different/home"],
	[`${root}/host/omo-bridge/bridge.ts`, "/different/bridge.ts"],
	["exit timeout = 5", "missing timeout = 5"],
])("rejects an unproved bridge service owner: %s", (before, after) => {
	// Given
	const changed = report.replace(before, after);
	// When / Then
	expect(() => bridgeOwner(changed, 12345, root)).toThrow(BridgeOwnerError);
});

test("retains process-group and timeout changes in the reviewed owner record", () => {
	// Given
	const changed = report.replace("exit timeout = 5", "exit timeout = 12")
		.replace("keepalive | inferred program", "keepalive | abandon process group | inferred program");
	// When / Then
	expect(bridgeOwner(changed, 12345, root)).not.toEqual(bridgeOwner(report, 12345, root));
});
