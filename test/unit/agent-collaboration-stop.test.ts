import { test } from "bun:test";
import { GUARDS, type Modules } from "./agent-collaboration-stop.guards.ts";

const src = process.env.STOP_MUTATION_SOURCE ?? new URL("../../src", import.meta.url).pathname;
const modules: Modules = {
	storage: await import(`${src}/store.ts`), hub: await import(`${src}/hub.ts`), approvals: await import(`${src}/approvals.ts`),
	files: await import(`${src}/agent/files.ts`), collaboration: await import(`${src}/agent/collaboration.ts`),
};
for (const guard of GUARDS) test(guard.name, () => guard.run(modules), 30000);
