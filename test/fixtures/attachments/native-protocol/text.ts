import { invoke } from "./harness.ts";
import { validateContract } from "../contracts/contracts.ts";

export type TextCursor = { readonly originalSha256: string; readonly representationSha256: string; readonly offset: number };
export type TextPage = { readonly page: number; readonly representation: "native-text" | "ocr-text" | "verified-blank"; readonly text: string };
export type TextFrame = {
	readonly requestId: string;
	readonly type: "document.complete";
	readonly originalSha256: string;
	readonly representationSha256: string;
	readonly coverage: { readonly totalPages: number; readonly pages: readonly { readonly page: number; readonly representation: string }[] };
	readonly content: readonly { readonly type: "text"; readonly text: string }[];
	readonly textRange: { readonly start: number; readonly end: number; readonly totalScalars: number; readonly totalBytes: number };
	readonly nextCursor?: TextCursor;
};

export const textRequest = (options: { readonly cursor?: TextCursor; readonly lineLimit?: number } = {}) => ({
	version: 1, requestId: "80000000-0000-4000-8000-000000000001", operation: "document.text",
	originalBase64: "YWJj", options: { format: "txt", ...options },
});

export async function readText(pages: readonly TextPage[], options: Parameters<typeof textRequest>[0] = {}): Promise<TextFrame> {
	const result = await invoke("text", JSON.stringify(textRequest(options)), JSON.stringify(pages));
	if (result.exit !== 0) throw new Error(`native_text_failed: ${result.stderr}`);
	const value: TextFrame = JSON.parse(result.stdout);
	if (!validateContract("helperFrame", value)) throw new Error("native_text_frame_contract");
	return value;
}
