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

/** Improvement 993: said instead of `normal` while the total is below the ceiling, by what the computer lacks for one more slot. */
const GROWTH_WORDS = {
	nothing: { ko: "최대 {ceiling}개까지 다시 늘릴 수 있음", en: "can grow back to {ceiling}" },
	memory: { ko: "빈 메모리가 적어 최대 {ceiling}개까지 아직 늘리지 못함", en: "too little free memory to grow back to {ceiling} yet" },
	cpu: { ko: "CPU 사용이 많아 최대 {ceiling}개까지 아직 늘리지 못함", en: "CPU too busy to grow back to {ceiling} yet" },
} as const satisfies Record<string, Readonly<Record<Language, string>>>;
const OVER_WORDS: Readonly<Record<Language, string>> = { ko: "먼저 시작한 명령은 끝까지 돕니다", en: "commands that already run go on to their end" };

function isGrowth(lacks: string): lacks is keyof typeof GROWTH_WORDS {
	return Object.hasOwn(GROWTH_WORDS, lacks);
}

/** The heavy slots as the wait line and `zigmini doctor` show them; `ceiling` and `lacks` as in Capacity. */
export interface ShownCapacity {
	/** Commands that hold a slot. */
	readonly used: number;
	readonly total: number;
	readonly ceiling?: number;
	/** The capacity reason word of the feed contract; `default` without a fresh capacity file. */
	readonly reason: string;
	readonly lacks?: string;
}

/**
 * What is said behind `<used>/<total>`: why the total is what it is, and that running commands go on when there are more of them than
 * slots. After a cut that read "2/1, normal", which looked broken and did not say that slots can come back.
 */
export function capacityWords({ used, total, ceiling = total, reason, lacks = "nothing" }: ShownCapacity, lang: Language): string[] {
	const word = reason === "normal" && total < ceiling && isGrowth(lacks) ? GROWTH_WORDS[lacks][lang].replace("{ceiling}", String(ceiling)) : reasonWord(reason, lang);
	return [...(word === null ? [] : [word]), ...(used > total ? [OVER_WORDS[lang]] : [])];
}

export function sizeText(bytes: number): string {
	return bytes < GIB ? `${Math.ceil(bytes / 1024 ** 2)} MiB` : `${(bytes / GIB).toFixed(1)} GiB`;
}
