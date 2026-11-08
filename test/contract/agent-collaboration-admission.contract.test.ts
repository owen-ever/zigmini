import { test } from "bun:test";
import { admissionNative } from "../fixtures/agent-collaboration-admission-native.ts";

test("registered native admission preserves owner barrier FIFO and consumed before ACK", async () => {
	// Given/When: actual registered tools and native transport use an isolated scripted provider.
	await admissionNative();
	// Then: the fixture asserts exact durable entry receipts before releasing the ACK.
}, 180000);

test("R1 owner replacement before peer claim preserves eventual exact queued execution", async () => {
	// Given/When: real native binding is reserved, then an actual owner turn wins before Store claim.
	await admissionNative("owner");
	// Then: the same queued activation/input is consumed once after the owner settles.
}, 180000);
