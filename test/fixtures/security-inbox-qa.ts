import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { startInboxServer } from "./inbox-server.ts";
import { within } from "../contract/harness.ts";

/** Actual gateway and native host with the existing local fake provider. */
export async function startSecurityInboxQa() {
	const receiptFailure = process.env.ZGW_SECURITY_QA_RECEIPT_FAILURE === "1";
	// Only before startup or while the owned gateway is stopped.
	const receiptFault = (dataDir: string, enabled: boolean) => {
		const db = new Database(join(dataDir, "gateway.sqlite"));
		try {
			db.exec(enabled ? `CREATE TRIGGER qa_receipt_failure BEFORE UPDATE ON security_holds
				WHEN json_type(NEW.data, '$.receipt') = 'object'
				BEGIN SELECT RAISE(ABORT, 'synthetic_receipt_write_failure'); END;` :
				"DROP TRIGGER IF EXISTS qa_receipt_failure");
			return db.query<{ count: number }, []>("SELECT count(*) AS count FROM events WHERE type = 'main.user.pending'").get()!.count;
		} finally { db.close(); }
	};
	const gateway = await startInboxServer({
		prepare: receiptFailure ? (_harness, dataDir) => { receiptFault(dataDir, true); } : undefined,
	});
	// The emulator reaches its host through this standard Android NAT alias.
	const appUrl = new URL(gateway.appUrl);
	appUrl.hostname = "10.0.2.2";
	writeFileSync(join(gateway.harness.home, "access.json"), JSON.stringify({ url: appUrl.href }));
	// One integrated QA session owns the gateway, fake provider and optional emulator.
	const sdk = process.env.ZGW_SECURITY_QA_ANDROID_SDK;
	const emulator = sdk ? Bun.spawn([
		join(sdk, "emulator/emulator"), "-avd", "zgw-security-9cecda8d",
		"-port", "5588", "-grpc", "8568", "-no-window", "-no-audio",
		"-no-snapshot", "-no-boot-anim", "-gpu", "swiftshader",
	], {
		stdin: "ignore", stdout: "inherit", stderr: "inherit",
		env: { ...process.env, ANDROID_SDK_ROOT: sdk, ANDROID_AVD_HOME: "/tmp/zgw-security-9cecda8d-avd",
			ANDROID_ADB_SERVER_PORT: "15089", ADB_SERVER_SOCKET: "tcp:127.0.0.1:15089" },
	}) : undefined;
	let restarting = false;
	const control = Bun.serve({
		hostname: "127.0.0.1",
		port: 0,
		async fetch(req) {
			if (req.headers.has("origin")) return new Response("forbidden", { status: 403 });
			const path = new URL(req.url).pathname;
			if (req.method === "POST" && path === "/restart") {
				if (restarting) return Response.json({ error: "restart_in_progress" }, { status: 409 });
				restarting = true;
				try {
					let pendingBeforeRestart: number | undefined;
					await gateway.restart(async () => {
						if (receiptFailure) pendingBeforeRestart = receiptFault(gateway.dataDir, false);
					});
					return Response.json({ restarted: true, pendingBeforeRestart });
				} finally {
					restarting = false;
				}
			}
			if (req.method === "GET" && path === "/counts") {
				return Response.json({
					providerRequests: gateway.harness.fakeModelRequests().length,
					nativeCommands: gateway.rpcCommands.length,
					gatewayPid: gateway.gatewayPid,
				});
			}
			return new Response("not found", { status: 404 });
		},
	});
	return {
		webUrl: gateway.webUrl,
		appUrl: gateway.appUrl,
		emulatorUrl: appUrl.origin,
		controlUrl: `http://127.0.0.1:${control.port}`,
		ids: gateway.ids,
		async stop() {
			control.stop(true);
			const stopped = await Promise.allSettled([
				gateway.stop(),
				(async () => {
					if (!emulator || emulator.exitCode !== null) return;
					emulator.kill("SIGTERM");
					try { await within(emulator.exited, "security QA emulator exit", 15_000); }
					catch (error) {
						emulator.kill("SIGKILL");
						await within(emulator.exited, "security QA forced emulator exit", 5_000);
						throw error;
					}
				})(),
			]);
			const failures = stopped.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
			if (failures.length) throw new AggregateError(failures, "security QA cleanup failed");
		},
	};
}

if (import.meta.main) {
	const server = await startSecurityInboxQa();
	console.log(`SECURITY_QA_READY ${JSON.stringify({
		qaPid: process.pid,
		webUrl: server.webUrl, appUrl: server.appUrl, emulatorUrl: server.emulatorUrl,
		controlUrl: server.controlUrl, ids: server.ids,
	})}`);
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const shutdown = () => {
		if (stopping) return;
		stopping = true;
		void server.stop().then(stopped.resolve, stopped.reject);
	};
	process.once("SIGINT", shutdown);
	process.once("SIGTERM", shutdown);
	const deadline = setTimeout(shutdown, 30 * 60_000);
	try {
		await stopped.promise;
		console.log("SECURITY_QA_CLEANED");
	} finally {
		clearTimeout(deadline);
	}
}
