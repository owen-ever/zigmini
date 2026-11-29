// Agent isolation todo 18 fault injection, loaded as an engine extension by work-stop-evidence.contract.test.ts: in a session whose file
// name contains `t18-f-block`, one owned-execution source answers every session Stop with an execution it could not end. Other sessions
// get no source.
type Receipt = { stopped: { id: string }[]; failed: { id: string; reason: string }[] };
type Registry = { register(sessionId: string, kind: string, stop: () => Promise<Receipt>): () => void };
type Context = { readonly sessionManager: { getSessionId(): string; getSessionFile?(): string | undefined } };
interface Api { on(event: "session_start" | "session_shutdown", handler: (event: unknown, ctx: Context) => void): void }

export default function t18FailingSource(pi: Api): void {
	let off: (() => void) | undefined;
	pi.on("session_start", (_event, ctx) => {
		off?.();
		off = undefined;
		if (!ctx.sessionManager.getSessionFile?.()?.includes("t18-f-block")) return;
		const registry = (globalThis as Record<symbol, Registry | undefined>)[Symbol.for("senpi.ownedExecution")];
		off = registry?.register(ctx.sessionManager.getSessionId(), "fixture",
			async () => ({ stopped: [], failed: [{ id: "fixture-holdout", reason: "fixture: this execution survived the stop" }] }));
	});
	pi.on("session_shutdown", () => {
		off?.();
		off = undefined;
	});
}
