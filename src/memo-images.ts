import { mediaFile } from "./media.ts";
import type { Memo, MemoPatch } from "./store.ts";

export const MEMO_MAX_CHARS = 100_000;
export const MEMO_MAX_IMAGES = 2;

export type MemoPatchError = "nothing_to_save" | "memo_too_long" | "too_many_images" | "invalid_image_refs";

export type MemoPatchResult =
	| {
			readonly ok: true;
			readonly patch: MemoPatch;
			readonly clientId: string | null;
	  }
	| {
			readonly ok: false;
			readonly error: MemoPatchError;
			readonly status: 400 | 413;
	  };

type MemoPatchBuilder = {
	text?: string;
	width?: number;
	height?: number;
	images?: string[];
};

export type MemoUpdatedData = Memo & {
	readonly clientId: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseMemoPatch(body: unknown, mediaDir: string): MemoPatchResult {
	const input = isRecord(body) ? body : {};
	const patch: MemoPatchBuilder = {};

	if (typeof input.text === "string") patch.text = input.text;
	for (const key of ["width", "height"] as const) {
		const value = input[key];
		if (typeof value === "number" && Number.isFinite(value)) {
			patch[key] = Math.round(Math.min(Math.max(value, 100), 4_000));
		}
	}

	if ("images" in input) {
		if (!Array.isArray(input.images) || input.images.some((image) => typeof image !== "string")) {
			return { ok: false, error: "invalid_image_refs", status: 400 };
		}
		if (input.images.length > MEMO_MAX_IMAGES) return { ok: false, error: "too_many_images", status: 400 };
		const images: string[] = [];
		for (const image of input.images) {
			if (typeof image !== "string" || !mediaFile(mediaDir, image)) {
				return { ok: false, error: "invalid_image_refs", status: 400 };
			}
			images.push(image);
		}
		patch.images = images;
	}

	if (Object.keys(patch).length === 0) return { ok: false, error: "nothing_to_save", status: 400 };
	if ((patch.text?.length ?? 0) > MEMO_MAX_CHARS) return { ok: false, error: "memo_too_long", status: 413 };
	return { ok: true, patch, clientId: typeof input.clientId === "string" ? input.clientId : null };
}

export function memoUpdatedData(memo: Memo, clientId: string | null): MemoUpdatedData {
	return { ...memo, images: [...memo.images], clientId };
}
