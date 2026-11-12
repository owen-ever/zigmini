import { expect, test } from "bun:test";
import { isolatedQ03Environment } from "../fixtures/attachments/runtime/live-q03-env.ts";
import { inboxGatewayInheritedEnvironment } from "../fixtures/inbox-server.ts";

test("Q03 host inherits only the required non-secret operating environment", () => {
	expect(isolatedQ03Environment({
		PATH: "/synthetic/bin", USER: "synthetic", LOGNAME: "synthetic", SHELL: "/bin/sh",
		TMPDIR: "/synthetic/tmp", LANG: "en_US.UTF-8",
		OPENAI_API_KEY: "synthetic-private", ANTHROPIC_API_KEY: "synthetic-private",
		CLAUDE_CODE_OAUTH_TOKEN: "synthetic-private", HTTP_PROXY: "synthetic-private",
		NODE_OPTIONS: "synthetic-private", HOME: "/synthetic/home",
	})).toEqual({
		PATH: "/synthetic/bin", USER: "synthetic", LOGNAME: "synthetic", SHELL: "/bin/sh",
		TMPDIR: "/synthetic/tmp", LANG: "en_US.UTF-8",
	});
});

test("Q03 host does not manufacture missing environment values", () => {
	expect(isolatedQ03Environment({ PATH: "/synthetic/bin", USER: undefined })).toEqual({ PATH: "/synthetic/bin" });
});

test("Q03 isolated gateway does not inherit credentials or installation-specific paths", () => {
	const inherited = {
		PATH: "/synthetic/bin", LANG: "en_US.UTF-8", OPENAI_API_KEY: "synthetic-secret",
		ZGW_VOICE_SETTING_FILE: "/synthetic/private", ZGW_SECURITY_CHECK_FILE: "/synthetic/private",
	};
	expect(inboxGatewayInheritedEnvironment(inherited, true)).toEqual({ PATH: "/synthetic/bin", LANG: "en_US.UTF-8" });
	// Bugs 306/309: the ordinary isolated gateway also drops the installed gateway's file paths, but keeps other values.
	expect(inboxGatewayInheritedEnvironment(inherited, false)).toEqual({ PATH: "/synthetic/bin", LANG: "en_US.UTF-8", OPENAI_API_KEY: "synthetic-secret" });
});
