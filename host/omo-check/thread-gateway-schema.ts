#!/usr/bin/env bun
/**
 * 버그 73: thread gateway 스키마 비교 (읽기 전용, ./doctor.sh 와 ./check-omo.sh 가 부릅니다).
 *
 *   bun host/omo-check/thread-gateway-schema.ts doctor   운영 OMO와 에이전트 폴더의 스키마를 비교합니다.
 *                                                       경고가 있으면 종료 코드 3, 없으면 0입니다.
 *
 * thread gateway는 OMO가 에이전트 폴더에 두는 세션 등록·메일함·완료 알림 저장소입니다.
 * - 저장소: <에이전트 폴더>/gateway/gateway.sqlite. 스키마 버전은 그 파일의 SQLite `PRAGMA user_version` 입니다.
 * - OMO 바이너리가 아는 최대 버전: omo-ai/plugin/extensions/gateway-store-worker.mjs 의 마이그레이션 배열 길이입니다.
 *   OMO는 `if(t>Le.length)throw new Ne(t,Le.length)` 로 비교하고 "Gateway schema N is newer than this binary's
 *   supported version M." 오류를 냅니다(5.1.30 2행, 5.1.19 에서는 배열 이름이 `ke`).
 * 저장소는 운영 OMO가 쓰는 중입니다. 원본을 SQLite로 열지 않습니다(잠금·WAL 체크포인트를 만들지 않음).
 * gateway.sqlite 와 -wal 파일을 임시 폴더에 복사하고 그 복사본만 엽니다. 임시 폴더는 항상 지웁니다.
 */
import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

export const WORKER = join("node_modules", "omo-ai", "plugin", "extensions", "gateway-store-worker.mjs");
export const STORE = join("gateway", "gateway.sqlite");
export const LOG_WARNING = "is newer than this binary's supported version";
/** host/omo-bridge/bridge.ts prints this line first on every bridge start. */
export const BRIDGE_START = "omo bridge: using ";

export type StoreReading =
	| { readonly state: "ok"; readonly version: number }
	| { readonly state: "missing" }
	| { readonly state: "unreadable"; readonly reason: string };
export type Verdict = "newer" | "ok" | "missing" | "unknown";
export interface Support { readonly label: string; readonly supported: number | null; readonly error: string | null }
export interface Report { readonly lines: string[]; readonly warn: boolean }

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Same rule as host/omo-bridge/bridge.ts: the production OMO runs with this agent dir. */
export function defaultAgentDir(): string {
	return process.env.ZGW_OMO_AGENT_DIR ?? join(process.env.HOME ?? ".", ".omo", "agent");
}

function stringEnd(text: string, start: number): number {
	const quote = text[start];
	for (let i = start + 1; i < text.length; i++) {
		if (text[i] === "\\") i++;
		else if (text[i] === quote) return i;
	}
	throw new Error("migration_list_unclosed_string");
}

/** Counts the top-level elements of the array literal whose `[` is at `open`. Returns null when the list never closes. */
export function countElements(text: string, open: number): number | null {
	let depth = 1;
	let commas = 0;
	let content = false;
	for (let i = open + 1; i < text.length; i++) {
		const ch = text[i]!;
		if (ch === '"' || ch === "'" || ch === "`") {
			i = stringEnd(text, i);
			content = true;
		} else if (ch === "[" || ch === "{" || ch === "(") {
			depth++;
			content = true;
		} else if (ch === "]" || ch === "}" || ch === ")") {
			depth--;
			if (depth === 0) return content ? commas + 1 : 0;
		} else if (ch === "," && depth === 1) commas++;
		else if (ch.trim() !== "") content = true;
	}
	return null;
}

/** The highest thread gateway schema the OMO installed in `omoDir` can open. Throws when the bundle has another shape. */
export function supportedSchema(omoDir: string): number {
	const text = readFileSync(join(omoDir, WORKER), "utf8");
	const check = /if\(([\w$]+)>([\w$]+)\.length\)throw new [\w$]+\(\1,\2\.length\)/.exec(text);
	if (!check) throw new Error(`schema_check_not_found:${WORKER}`);
	const list = check[2]!.replaceAll("$", "\\$");
	const declaration = new RegExp(`(?:var|let|const|,)\\s*${list}=\\[`).exec(text);
	if (!declaration) throw new Error(`migration_list_not_found:${check[2]}`);
	const count = countElements(text, declaration.index + declaration[0].length - 1);
	if (count === null) throw new Error(`migration_list_unclosed:${check[2]}`);
	return count;
}

/** Reads `PRAGMA user_version` from a temp copy of the store (and its WAL); the live file is only read as bytes. */
export function readStoreSchema(agentDir: string): StoreReading {
	const store = join(agentDir, STORE);
	if (!existsSync(store)) return { state: "missing" };
	const dir = mkdtempSync(join(tmpdir(), "zgw-thread-gateway-"));
	try {
		const copy = join(dir, "gateway.sqlite");
		copyFileSync(store, copy);
		if (existsSync(`${store}-wal`)) copyFileSync(`${store}-wal`, `${copy}-wal`);
		const db = new Database(copy);
		try {
			const row = db.query("PRAGMA user_version").get() as { user_version: number } | null;
			return { state: "ok", version: Number(row?.user_version) };
		} finally {
			db.close();
		}
	} catch (error) {
		return { state: "unreadable", reason: message(error) };
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
}

export function verdict(store: StoreReading, supported: number | null): Verdict {
	if (store.state === "missing") return "missing";
	if (store.state !== "ok" || supported === null) return "unknown";
	return store.version > supported ? "newer" : "ok";
}

export function warningsSinceStart(text: string): { readonly count: number; readonly last: string | null } {
	const lines = text.split("\n");
	let start = -1;
	lines.forEach((line, index) => {
		if (line.startsWith(BRIDGE_START)) start = index;
	});
	const hits = lines.slice(start + 1).filter((line) => line.includes(LOG_WARNING));
	return { count: hits.length, last: hits.at(-1) ?? null };
}

export function support(omoDir: string): Support {
	const label = existsSync(omoDir) ? basename(realpathSync(omoDir)) : basename(omoDir);
	try {
		return { label, supported: supportedSchema(omoDir), error: null };
	} catch (error) {
		return { label, supported: null, error: message(error) };
	}
}

export function storeText(store: StoreReading): string {
	if (store.state === "ok") return `스키마 ${store.version}`;
	if (store.state === "missing") return "없음";
	return `읽지 못함(${store.reason})`;
}

function supportText(omo: Support): string {
	return omo.supported === null ? `읽지 못함(${omo.error})` : String(omo.supported);
}

export function doctorReport(paths: { readonly agentDir: string; readonly omoDir: string; readonly bridgeLog: string }): Report {
	const store = readStoreSchema(paths.agentDir);
	const omo = support(paths.omoDir);
	const lines = [
		`(정보) 저장소 ${join(paths.agentDir, STORE)}: ${storeText(store)}`,
		`(정보) 운영 OMO ${omo.label} 지원 최대: ${supportText(omo)}`,
	];
	let warn = false;
	const result = verdict(store, omo.supported);
	if (result === "newer") {
		warn = true;
		lines.push(`[경고] thread gateway 스키마  저장소 ${storeText(store)} > 운영 OMO ${omo.label} 지원 ${omo.supported}. 더 새 OMO가 같은 에이전트 폴더를 썼습니다. 운영 OMO가 세션을 등록하지 못합니다.`);
	} else if (result === "ok") lines.push(`[정상] thread gateway 스키마  저장소 ${storeText(store)} <= 운영 OMO 지원 ${omo.supported}`);
	else if (result === "missing") lines.push("[정상] thread gateway 스키마  저장소 없음 (OMO가 처음 쓸 때 만듭니다)");
	else lines.push("[확인 실패] thread gateway 스키마  위 (정보) 줄을 확인하세요");
	if (!existsSync(paths.bridgeLog)) {
		lines.push(`(정보) 브리지 로그 없음: ${paths.bridgeLog}`);
		return { lines, warn };
	}
	const log = warningsSinceStart(readFileSync(paths.bridgeLog, "utf8"));
	if (log.count > 0) {
		warn = true;
		lines.push(`[경고] 브리지 로그  마지막 브리지 시작 뒤 스키마 경고 ${log.count}줄. 마지막: ${log.last}`);
	} else lines.push("(정보) 브리지 로그: 마지막 브리지 시작 뒤 스키마 경고 없음");
	return { lines, warn };
}

export function candidateReport(candidateDir: string, productionDir: string | null, agentDir: string) {
	const store = readStoreSchema(agentDir);
	const candidate = support(candidateDir);
	const production = productionDir === null ? null : support(productionDir);
	const lines = [
		`thread gateway 스키마: 저장소 ${storeText(store)} (${join(agentDir, STORE)}), 후보 ${candidate.label} 지원 ${supportText(candidate)}, ` +
			`운영 ${production === null ? "고정 없음" : `${production.label} 지원 ${supportText(production)}`}`,
	];
	if (verdict(store, candidate.supported) === "newer") {
		lines.push(`경고: 저장소(${storeText(store)})가 후보 ${candidate.label} 지원(${candidate.supported})보다 새롭습니다. 이 후보로 바꾸면 세션을 등록하지 못합니다.`);
	}
	if (production !== null && verdict(store, production.supported) === "newer") {
		lines.push(`경고: 저장소(${storeText(store)})가 운영 OMO ${production.label} 지원(${production.supported})보다 새롭습니다. 지금 운영 OMO가 세션을 등록하지 못합니다.`);
	}
	if (production !== null && candidate.supported !== null && production.supported !== null && candidate.supported > production.supported) {
		lines.push(`주의: 후보는 스키마를 ${candidate.supported}까지 올립니다. 후보가 같은 에이전트 폴더를 쓰면 운영 OMO ${production.label}(지원 ${production.supported})가 세션을 등록하지 못합니다.`);
	}
	return { lines, data: { agentDir, store, candidate, production } };
}

if (import.meta.main) {
	if (Bun.argv[2] !== "doctor") {
		console.error("usage: bun host/omo-check/thread-gateway-schema.ts doctor");
		process.exit(2);
	}
	const zgwHome = process.env.ZGW_HOME ?? join(process.env.HOME ?? ".", ".zigmini-gateway");
	const report = doctorReport({ agentDir: defaultAgentDir(), omoDir: join(zgwHome, "omo", "current"), bridgeLog: join(zgwHome, "logs", "bridge.log") });
	for (const line of report.lines) console.log(line);
	process.exitCode = report.warn ? 3 : 0;
}
