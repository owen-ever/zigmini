import { readFileSync } from "node:fs";

type Context = {
	readonly goalStoreFile?: string;
	readonly sessionManager: {
		getSessionId(): string;
		getSessionFile(): string | undefined;
		getBranch(): unknown[];
	};
};

type Api = {
	on(name: "session_start", handler: (event: unknown, ctx: Context) => void): void;
	readonly rpc: { handle(name: string, handler: () => unknown): void };
};

export default function continuityProbe(pi: Api): void {
	let context: Context | undefined;
	pi.on("session_start", (_event, ctx) => {
		context = ctx;
	});
	pi.rpc.handle("zgw.contract.continuity_state", async () => {
		if (!context?.goalStoreFile) throw new Error("fixture context unavailable");
		return {
			sessionId: context.sessionManager.getSessionId(),
			sessionPath: context.sessionManager.getSessionFile(),
			goal: JSON.parse(readFileSync(context.goalStoreFile, "utf8")),
			branch: await context.sessionManager.getBranch(),
		};
	});
}
