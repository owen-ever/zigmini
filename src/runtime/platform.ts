import { posix, win32 } from "node:path";
import type { Text } from "../server-text.ts";

/**
 * Improvement 700 (Windows): the one place that says which computers zigmini runs on and what the Windows version leaves out.
 * Every function takes the platform, so a test on a Mac drives the Windows branch.
 */

/** Windows means Windows 10 and 11 on x64. package.json `os` and `cpu` follow this list (scripts/package-shape.ts checks it). */
export const SUPPORTED_PLATFORMS: readonly { readonly platform: string; readonly arch: string }[] = [
	{ platform: "darwin", arch: "arm64" },
	{ platform: "win32", arch: "x64" },
];

export function platformSupported(platform: string, arch: string): boolean {
	return SUPPORTED_PLATFORMS.some((entry) => entry.platform === platform && entry.arch === arch);
}

export function isWindows(platform: string = process.platform): boolean {
	return platform === "win32";
}

/** The path rules (separator, absolute paths, PATH delimiter) of a platform. */
export function platformPath(platform: string = process.platform): typeof posix {
	return isWindows(platform) ? win32 : posix;
}

/** Whether `path` is `folder` or lies inside it; both absolute, by the rules of the platform. */
export function insideFolder(folder: string, path: string, platform: string = process.platform): boolean {
	const rules = platformPath(platform);
	const relative = rules.relative(folder, path);
	return relative !== ".." && !relative.startsWith(`..${rules.sep}`) && !rules.isAbsolute(relative);
}

/** What the Windows version does not do yet, with the sentence the user reads. Removing a line turns the feature on there. */
const WINDOWS_UNSUPPORTED = {
	services: { en: "Starting, stopping and automatic start by command are not supported on Windows yet.", ko: "윈도우에서는 명령으로 켜기, 끄기와 자동 시작을 아직 지원하지 않습니다." },
	update: { en: "Updating from zigmini is not supported on Windows yet.", ko: "윈도우에서는 zigmini 안에서 업데이트하기를 아직 지원하지 않습니다." },
	migrate: { en: "Moving an old installation is a Mac feature. Windows has no old installation.", ko: "옛 설치를 옮기는 기능은 맥 전용입니다. 윈도우에는 옛 설치가 없습니다." },
	voice: { en: "Voice is not supported on Windows yet.", ko: "윈도우에서는 음성을 아직 지원하지 않습니다." },
	scheduleScript: { en: "Scheduled scripts are not supported on Windows yet. A written instruction works.", ko: "윈도우에서는 스크립트 예약을 아직 지원하지 않습니다. 글로 쓴 지시문은 예약할 수 있습니다." },
	phone: { en: "Connecting a phone is not supported on Windows yet.", ko: "윈도우에서는 폰 연결을 아직 지원하지 않습니다." },
	trash: { en: "Moving files to the Recycle Bin is not supported on Windows yet. Nothing was deleted.", ko: "윈도우에서는 휴지통으로 옮기기를 아직 지원하지 않습니다. 아무것도 지우지 않았습니다." },
	doctor: { en: "The check command (doctor) is not supported on Windows yet.", ko: "윈도우에서는 점검 명령(doctor)을 아직 지원하지 않습니다." },
	rotate: { en: "Replacing the main session by command is not supported on Windows yet.", ko: "윈도우에서는 명령으로 main 세션 바꾸기를 아직 지원하지 않습니다." },
	heavy: { en: "The heavy command queue is a developer tool for the Mac. It does not run on Windows.", ko: "무거운 명령 순서 기능은 맥에서 쓰는 개발 도구입니다. 윈도우에서는 돌지 않습니다." },
} as const satisfies Record<string, Text>;
export type PlatformFeature = keyof typeof WINDOWS_UNSUPPORTED;

/** The sentence to show when this platform does not have the feature, or null when it does. */
export function unsupportedFeature(feature: PlatformFeature, platform: string = process.platform): Text | null {
	return isWindows(platform) ? WINDOWS_UNSUPPORTED[feature] : null;
}
