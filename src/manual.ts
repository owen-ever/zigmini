import { join } from "node:path";
import { say, type Text } from "./server-text.ts";

/**
 * The user manual (docs/manual.md, docs/manual.ko.md) for the web 설정 "매뉴얼" button and the app's work status screen.
 * Read only, on the web port and, behind the app device gate, on the app port. Korean is the default language.
 */
export const MANUAL_PATH = "/api/manual";
export const MANUAL_DIR = join(import.meta.dir, "..", "docs");
export type ManualLang = "ko" | "en";

const UNKNOWN_LANG: Text = { en: "lang must be ko or en.", ko: "lang은 ko 또는 en입니다." };
const MANUAL_MISSING: Text = {
	en: "This installation has no manual file. Update the gateway.",
	ko: "이 설치에는 매뉴얼 파일이 없습니다. 게이트웨이를 업데이트하세요.",
};

/** The `lang` query value as a language: missing or empty is Korean; anything but `ko` or `en` is null. */
export function manualLang(value: string | null): ManualLang | null {
	if (value === null || value === "" || value === "ko") return "ko";
	return value === "en" ? "en" : null;
}

export function manualFile(lang: ManualLang): string {
	return lang === "en" ? "manual.md" : "manual.ko.md";
}

/** `GET /api/manual?lang=ko|en`: the Markdown text; 400 for another language, 404 with a hint when the file is missing. */
export async function serveManual(req: Request, url: URL, dir: string = MANUAL_DIR): Promise<Response> {
	if (req.method !== "GET") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	const lang = manualLang(url.searchParams.get("lang"));
	if (lang === null) return Response.json({ error: "unknown_lang", message: say(UNKNOWN_LANG) }, { status: 400 });
	const file = Bun.file(join(dir, manualFile(lang)));
	if (!(await file.exists())) {
		return Response.json({ error: "manual_missing", message: say(MANUAL_MISSING) }, { status: 404 });
	}
	return new Response(file, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "no-cache", "content-language": lang } });
}
