import { test } from "bun:test";
import * as notifications from "../../web/notifications.js";
import { GUARDS } from "./notification-web.guards.ts";

for (const guard of GUARDS) {
	test(`notification-web guard: ${guard.name}`, () => guard.run(notifications));
}
