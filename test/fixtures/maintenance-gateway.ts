import { Hub } from "../../src/hub.ts";

const admit = Hub.prototype.admitWorkRequest;
let initialRecovery = true;
// The first admission is main.ts's connection recovery. Observe its real
// finally/release boundary, not the earlier public transport-ready event.
Hub.prototype.admitWorkRequest = async function (operation) {
	const response = await admit.call(this, operation);
	if (initialRecovery) {
		initialRecovery = false;
		console.log("ZGW_MAINTENANCE_INITIAL_RECOVERY_SETTLED");
	}
	return response;
};

await import("../../src/main.ts");
