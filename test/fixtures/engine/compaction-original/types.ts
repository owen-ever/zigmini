// 357 work 1: the shapes of the plan's fixed interface (OriginalInputV1, ProtectedOriginalV1) and of the patched engine
// modules the E1 guards call. Kept beside the engine declarations so a test can fail when the two drift.

export type Origin = "human" | "delegated";

export interface OriginalInputV1 {
	readonly version: 1;
	readonly inputId: string;
	readonly origin: Origin;
	readonly receiptId: string;
	readonly textBlocks: readonly string[];
}

export interface OriginalRecordV1 extends OriginalInputV1 {
	readonly entryId: string;
	readonly order: number;
}

export interface ProtectedOriginalV1 {
	readonly version: 1;
	readonly revision: number;
	readonly throughEntryId: string;
	readonly records: readonly OriginalRecordV1[];
	readonly digest: string;
}

export type Resolution =
	| { readonly ok: true; readonly snapshot: ProtectedOriginalV1 }
	| { readonly ok: false; readonly reason: "protected_original_corrupt" | "original_input_invalid" | "original_input_conflict";
		readonly entryId?: string; readonly inputId?: string; readonly detail?: string };

export interface TaskIntentModule {
	readonly ORIGINAL_INPUT_PROTECTION_VERSION: number;
	readonly PROTECTED_ORIGINAL_OPEN: string;
	readonly PROTECTED_ORIGINAL_CLOSE: string;
	originalInputError(value: unknown, clientInputId: string | undefined): string | undefined;
	captureOriginalInput(value: unknown, clientInputId: string | undefined): OriginalInputV1;
	protectedOriginalDigest(value: Omit<ProtectedOriginalV1, "digest">): string;
	protectedOriginalError(value: unknown): string | undefined;
	resolveProtectedOriginal(branchEntries: readonly unknown[]): Resolution;
	escapeProtectedOriginalDelimiters(text: string): string;
	renderProtectedOriginal(snapshot: ProtectedOriginalV1): string;
	stripProtectedOriginal(text: string): { readonly region: string | undefined; readonly body: string };
	assertProtectedOriginal(actual: unknown, expected: ProtectedOriginalV1, summary?: string): void;
}

export interface RpcValidationModule {
	rpcCommandPayloadError(command: unknown): string | undefined;
}

export interface RpcStateModule {
	buildRpcSessionState(session: unknown, lastAbortSource?: unknown): Record<string, unknown>;
}

/** The fast modules: the patched helpers, the RPC schema and the get_state projection. */
export interface Modules {
	readonly intent: TaskIntentModule;
	readonly validation: RpcValidationModule;
	readonly state: RpcStateModule;
}
