import { test } from "bun:test";
import { apiNative } from "../fixtures/agent-collaboration-api-native.ts";

test("registered main tool reaches authenticated HTTP and durable queued request", async () => {
	// Given/When: the actual installed native extension calls an isolated gateway.
	const report = await apiNative();
	// Then: the fixture asserts durable request, queued event and literal input.
	console.log("API_NATIVE_JSON", JSON.stringify(report));
}, 120000);
