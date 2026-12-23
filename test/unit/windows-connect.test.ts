import { test } from "bun:test";
import * as rpc from "../../src/engine/rpc-socket.ts";
import * as omo from "../../src/engine/omo-ai.ts";
import * as ready from "../../src/engine/ready.ts";
import * as gitBash from "../../src/engine/git-bash.ts";
import * as accounts from "../../src/model-accounts.ts";
import * as platform from "../../src/runtime/platform.ts";
import * as paths from "../../src/runtime/paths.ts";
import * as windowsProcess from "../../src/runtime/windows-process.ts";
import { GUARDS } from "./windows-connect.guards.ts";

const onMac = process.platform === "win32" ? test.skip : test;
/** These also check the Mac side, which needs a Mac's own links, file modes or path separators, so they run on a Mac only. */
const MAC_HOST = new Set([
	"windows-connects-through-the-engine-client-with-the-agent-key-root",
	"mac-keeps-the-authenticated-connection-when-both-modules-exist",
	"windows-refuses-a-missing-or-invalid-engine-client-without-a-raw-connection",
	"windows-always-starts-bun-with-the-engine-script-unless-a-candidate-is-explicit",
	"agent-dir-and-cwd-follow-the-gateway-on-windows-and-home-on-a-mac",
]);
for (const guard of GUARDS) (MAC_HOST.has(guard.name) ? onMac : test)(`windows connect: ${guard.name}`, () => guard.run({ rpc, omo, ready, gitBash, accounts, platform, paths, windowsProcess }));
