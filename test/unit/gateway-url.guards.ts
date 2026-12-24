import { strictEqual, throws } from "node:assert/strict";
import { join } from "node:path";
import type { Guard, MutationRegion } from "../fixtures/mutation.ts";

// Mutation guard tests for bug 756 (src/runtime/gateway-url.ts): which gateway the engine extension and the host tools call.

export type Modules = typeof import("../../src/runtime/gateway-url.ts");

export const MUTATION_REGIONS: readonly MutationRegion[] = [{ file: "src/runtime/gateway-url.ts", anchor: "export function gatewayUrl(" }];

const HOME = "/u";
const DEFAULT = "http://127.0.0.1:8700";
const exists = (path: string) => ["/u/.zigmini", "/u/.zigmini-gateway", "/elsewhere"].includes(path);
const MISSING = /^Error: gateway_address_missing/;

export const GUARDS: readonly Guard<Modules>[] = [
	{ name: "an-address-in-the-environment-wins-over-every-home", run: ({ gatewayUrl }) => {
		const work = "http://127.0.0.1:18701";
		strictEqual(gatewayUrl({ HOME, ZGW_WORK_URL: work, ZGW_PORT: "18702" }, exists), work);
		strictEqual(gatewayUrl({ HOME, ZGW_PORT: "18702" }, exists), "http://127.0.0.1:18702");
		strictEqual(gatewayUrl({ HOME, ZIGMINI_HOME: "/elsewhere", ZGW_WORK_URL: work }, exists), work);
		strictEqual(gatewayUrl({ HOME, ZIGMINI_HOME: "/elsewhere", ZGW_PORT: "18702" }, exists), "http://127.0.0.1:18702");
	} },
	{ name: "an-installed-home-without-an-address-keeps-the-default-port", run: ({ gatewayUrl }) => {
		// A terminal, a bridge registered by host/launchd/install.sh (PATH and ZGW_HOME only), and empty variables.
		strictEqual(gatewayUrl({ HOME }, exists), DEFAULT);
		strictEqual(gatewayUrl({ HOME, ZGW_HOME: "/u/.zigmini-gateway" }, exists), DEFAULT);
		strictEqual(gatewayUrl({ HOME, ZGW_HOME: "/u/.zigmini/" }, exists), DEFAULT);
		strictEqual(gatewayUrl({ HOME, ZGW_WORK_URL: "", ZGW_PORT: "", ZIGMINI_HOME: "" }, exists), DEFAULT);
	} },
	{ name: "any-other-home-has-to-be-told-its-gateway", run: ({ gatewayUrl }) => {
		throws(() => gatewayUrl({ HOME, ZIGMINI_HOME: "/elsewhere" }, exists), MISSING);
		throws(() => gatewayUrl({ HOME, ZGW_HOME: "/elsewhere" }, exists), MISSING);
	} },
	{ name: "a-task-host-in-a-temp-home-finds-no-installed-gateway", run: ({ gatewayUrl }) => {
		// The engine starts a task host with HOME and no ZGW_ variable.
		throws(() => gatewayUrl({ HOME: "/tmp/test/home" }, exists), MISSING);
		throws(() => gatewayUrl({ HOME: join(import.meta.dir, "no-such-home") }), MISSING);
	} },
];

export const load = async (src: string): Promise<Modules> => await import(join(src, "runtime/gateway-url.ts")) as Modules;
