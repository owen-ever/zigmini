import { test } from "bun:test";
import * as approvals from "../../src/approvals.ts";
import * as api from "../../src/attachments/api.ts";
import * as binding from "../../src/attachments/managed-binding.ts";
import * as service from "../../src/attachments/service.ts";
import * as original from "../../src/engine/original-input.ts";
import * as refs from "../../src/message-references.ts";
import * as client from "../../src/omo/client.ts";
import * as hub from "../../src/hub.ts";
import * as security from "../../src/security-check.ts";
import * as store from "../../src/store.ts";
import { GUARDS } from "./send-mode-message.guards.ts";

for (const guard of GUARDS) {
	test(`work 013ff0d3 send mode message: ${guard.name}`, () => guard.run({ hub, store, approvals, client, refs, api, security, service, binding, original }), 30_000);
}
