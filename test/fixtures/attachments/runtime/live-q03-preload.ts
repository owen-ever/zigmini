import { readFileSync } from "node:fs";
import { installQ03Bindings } from "./live-q03-bootstrap.ts";
import { Q03BoundaryError } from "./live-q03-policy.ts";
import { registerQ03PsHost } from "./q03-ps-register.ts";
import { createQ03BrokerSpawner } from "./q03-sdk-spawn.ts";
import { installQ03ModelGuard } from "./live-q03-runtime.ts";
import { createQ03Spawner } from "./live-q03-spawn.ts";

try {
	const core = process.env.ATTACHMENT_Q03_CORE;
	const authPath = process.env.ATTACHMENT_Q03_AUTH_PATH;
	const relay = process.env.ATTACHMENT_Q03_RELAY_ORIGIN;
	const binary = process.env.ATTACHMENT_Q03_CLAUDE_BIN;
	const hostRoot = process.env.ATTACHMENT_Q03_HOST_ROOT;
	const protectedHome = process.env.ATTACHMENT_Q03_PROTECTED_HOME;
	if (!core || !authPath || !relay || !binary || !hostRoot || !protectedHome) throw new Q03BoundaryError("invalid_request");
	const psSocket = process.env.ATTACHMENT_Q03_PS_SOCKET;
	const psToken = process.env.ATTACHMENT_Q03_PS_TOKEN;
	if (psSocket || psToken) {
		if (!psSocket || !psToken) throw new Q03BoundaryError("invalid_request");
		await registerQ03PsHost(psSocket, psToken);
	}
	const sdkSocket = process.env.ATTACHMENT_Q03_SDK_SOCKET;
	const sdkToken = process.env.ATTACHMENT_Q03_SDK_TOKEN;
	const sdkProxy = process.env.ATTACHMENT_Q03_SDK_PROXY;
	if (sdkSocket || sdkToken || sdkProxy) {
		if (!sdkSocket || !sdkToken || !sdkProxy || !psSocket) throw new Q03BoundaryError("invalid_request");
		await registerQ03PsHost(sdkSocket, sdkToken);
	}
	const raw: unknown = JSON.parse(readFileSync(authPath, "utf8"));
	if (raw === null || typeof raw !== "object" || Array.isArray(raw)) throw new Q03BoundaryError("invalid_request");
	const credential: unknown = Reflect.get(raw, "anthropic-subscription");
	const { AuthStorage } = await import(`${core}/auth-storage.js`);
	const lane = await import(`${core}/extensions/builtin/anthropic-subscription/auth-lane.js`);
	const sdk = await import(`${core}/extensions/builtin/anthropic-subscription/sdk-boundary.js`);
	const { ModelRuntime } = await import(`${core}/model-runtime.js`);
	const modelGuard = installQ03ModelGuard(ModelRuntime.prototype);
	try {
		const spawn = sdkSocket && sdkToken && sdkProxy
			? createQ03BrokerSpawner(binary, hostRoot, relay, protectedHome, sdkSocket, sdkToken, sdkProxy)
			: createQ03Spawner(binary, hostRoot, relay, protectedHome);
		const binding = installQ03Bindings(AuthStorage, lane, sdk, credential, relay, Date.now(), spawn,
			(shape) => {
				const stack = new Error().stack ?? "";
				const callers = ["session-stream.js", "session-registry.js", "auth-attempt.js", "stream.js"]
					.filter((name) => stack.includes(`/${name}:`));
				console.error(`Q03_SDK_SHAPE ${JSON.stringify({ ...shape, callers, observedAt: Date.now() })}`);
			});
		const restricted = sdk.getSdkBoundary();
		sdk.overrideSdkBoundary({
			...restricted,
			query: (input: unknown) => {
				const result: unknown = restricted.query(input);
				if (result !== null && typeof result === "object") {
					const initialization = Reflect.get(result, "initializationResult");
					if (typeof initialization === "function") {
						const pending: unknown = Reflect.apply(initialization, result, []);
						const report = (controlStatus: "resolved" | "rejected") => console.error(`Q03_SDK_SHAPE ${JSON.stringify({
							toolCount: 0, customServer: true, phase: "control-init", controlStatus, observedAt: Date.now(),
						})}`);
						void Promise.resolve(pending).then(() => report("resolved"), () => report("rejected"));
					}
				}
				return result;
			},
		});
		process.once("exit", () => { binding.restore(); modelGuard.restore(); });
	} catch (error) {
		modelGuard.restore();
		throw error;
	}
} catch (error) {
	const reason = error instanceof Q03BoundaryError ? error.code :
		error instanceof SyntaxError ? "invalid_auth_json" : "bootstrap_setup_failed";
	console.error(`Q03_PRELOAD_REFUSED ${reason}`);
	process.exit(70);
}
