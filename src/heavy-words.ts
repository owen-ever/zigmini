import type { Language } from "./cli/messages.ts";
import { GIB } from "./runtime/overlap-policy.ts";

/**
 * Improvement 514: the words of the 헤비슬롯 capacity reasons (the feed contract of the work-status cards), one list for the
 * CLI wait line and `zigmini doctor`. A word this list does not know (a newer gateway) has no reason part.
 */
const REASON_WORDS = {
	normal: { ko: "정상", en: "normal" },
	cpu_busy: { ko: "CPU 사용 많음", en: "CPU busy" },
	memory_low: { ko: "메모리 부족", en: "low memory" },
	memory_pressure: { ko: "메모리 압박", en: "memory pressure" },
	memory_critical: { ko: "메모리 매우 부족", en: "critically low memory" },
	swap_growth: { ko: "스왑 증가", en: "swap growing" },
	disk_low: { ko: "디스크 여유 적음", en: "low disk space" },
	disk_blocked: { ko: "디스크 부족, 새 명령 멈춤", en: "disk nearly full, new commands held" },
	default: { ko: "기본값", en: "default" },
} as const satisfies Record<string, Readonly<Record<Language, string>>>;

function isReason(reason: string): reason is keyof typeof REASON_WORDS {
	return Object.hasOwn(REASON_WORDS, reason);
}

export function reasonWord(reason: string, lang: Language): string | null {
	return isReason(reason) ? REASON_WORDS[reason][lang] : null;
}

export function sizeText(bytes: number): string {
	return bytes < GIB ? `${Math.ceil(bytes / 1024 ** 2)} MiB` : `${(bytes / GIB).toFixed(1)} GiB`;
}
