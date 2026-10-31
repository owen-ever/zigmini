// Installation-local, memory-only client state. Never persist held details or drafts.
export const HELD_PATH = "/api/security-check/held";
export const ALLOWED_PATH = "/api/settings/security-check/allowed-values";
export const BASELINE_PATH = "/api/settings/security-check/baseline";
const TERMINAL = new Set(["sent", "cancelled", "failed", "unconfirmed"]);
const STATUSES = new Set(["pending", "processing", ...TERMINAL]);

export function completeDetail(held) {
	return Array.isArray(held?.occurrences) && held.occurrences.length > 0 &&
		held.occurrences.every((o) => typeof o.canonicalValue === "string" && o.canonicalValue.length > 0);
}

export function canRestoreHeld(held, composer) {
	return held.source === "message" && (held.status === "cancelled" || held.status === "failed") &&
		held.conv === composer.conv && composer.text === "" && composer.images === 0 && composer.references === 0;
}

export function heldView(entry, online, supported) {
	const held = entry.held;
	const status = entry.uncertain ? "unconfirmed" : entry.busy && !TERMINAL.has(held.status) ? "processing" : held.status;
	return {
		status, remembered: entry.uncertain ? null : held.remembered,
		approve: online && supported && !entry.busy && !entry.uncertain && held.status === "pending" && completeDetail(held) && (!entry.request || entry.request.send),
		cancel: online && !entry.busy && !entry.uncertain && held.status === "pending" && (!entry.request || !entry.request.send),
		check: online && !entry.busy && (entry.uncertain || held.status === "processing" || held.status === "unconfirmed"),
		hide: !entry.busy && !entry.uncertain && TERMINAL.has(held.status),
	};
}

/** One controller for both surfaces; changed is synchronous, including the pre-await lock. */
export function createSecurityInbox(fetcher, changed = () => {}) {
	const entries = new Map();
	const hidden = new Set();
	const loads = new Map();
	let generation = 0;
	let online = false;
	let supported = false;

	function merge(held, confirmed = false) {
		if (!held || typeof held.id !== "string" || !Number.isSafeInteger(held.revision) || held.revision < 1 ||
			!STATUSES.has(held.status) || typeof held.remembered !== "boolean") return false;
		const previous = entries.get(held.id);
		if (previous && held.revision < previous.held.revision) return false;
		if (previous && held.revision === previous.held.revision) {
			if (!completeDetail(previous.held) && completeDetail(held) && !TERMINAL.has(previous.held.status)) {
				previous.held = { ...previous.held, occurrences: held.occurrences, draft: held.draft };
			}
			if (previous.draft === undefined && typeof held.draft === "string" && !TERMINAL.has(previous.held.status)) previous.draft = held.draft;
			if (confirmed) previous.uncertain = false;
		} else {
			const detail = previous && !TERMINAL.has(held.status) ? previous.held : {};
			const next = {
				held: { ...detail, ...held }, busy: previous?.busy ?? false, uncertain: false,
				draft: held.draft ?? previous?.draft, restored: previous?.restored ?? false,
			};
			// Keep the entry identity held by an in-flight request's finally block.
			if (previous) Object.assign(previous, next);
			else entries.set(held.id, next);
		}
		changed();
		return true;
	}

	async function detail(id) {
		if (!online || loads.has(id)) return;
		const epoch = generation;
		loads.set(id, epoch);
		try {
			const response = await fetcher(`${HELD_PATH}/${encodeURIComponent(id)}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
			const body = await response.json();
			if (epoch !== generation) return;
			if (!response.ok || body?.id !== id || !merge(body, true)) {
				const entry = entries.get(id);
				if (entry && !TERMINAL.has(entry.held.status)) entry.uncertain = true;
			}
		} catch {
			if (epoch !== generation) return;
			const entry = entries.get(id);
			if (entry && !TERMINAL.has(entry.held.status)) entry.uncertain = true;
		} finally {
			if (epoch === generation) {
				loads.delete(id);
				changed();
			}
		}
	}

	async function refresh() {
		const epoch = generation;
		try {
			const response = await fetcher(HELD_PATH, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
			const body = await response.json();
			if (epoch !== generation || !response.ok) return;
			const snapshots = body.held ?? [];
			const ids = new Set(snapshots.map((h) => h.id));
			const missing = [];
			for (const entry of entries.values()) {
				if (!ids.has(entry.held.id) && !TERMINAL.has(entry.held.status)) {
					entry.uncertain = true;
					missing.push(entry.held.id);
				}
			}
			for (const held of snapshots) merge(held);
			if (missing.length > 0) changed();
			// Store-backed gateways return terminal receipts through the dedicated detail endpoint.
			await Promise.all(missing.map((id) => detail(id)));
		} catch {
			// A missing response never proves non-delivery.
		} finally {
			if (epoch === generation) changed();
		}
	}

	async function decide(id, send) {
		const entry = entries.get(id);
		if (!entry) return;
		const view = heldView(entry, online, supported);
		if (!(send ? view.approve : view.cancel)) return;
		entry.request ??= {
			...(send ? { send: true, remember: true } : { send: false }),
			expectedRevision: entry.held.revision, submissionId: crypto.randomUUID(),
		};
		entry.busy = true;
		const epoch = generation;
		changed();
		try {
			const response = await fetcher(`${HELD_PATH}/${encodeURIComponent(id)}`, {
				method: "POST", headers: { "content-type": "application/json" },
				body: JSON.stringify(entry.request),
				signal: AbortSignal.timeout(30_000),
			});
			const body = await response.json();
			if (epoch !== generation) return;
			const snapshot = body?.held ?? body;
			const accepted = snapshot?.id === id && Number.isSafeInteger(snapshot.revision) && merge(snapshot);
			if ((!accepted || response.status >= 500) && !TERMINAL.has(entry.held.status)) entry.uncertain = true;
		} catch {
			if (epoch === generation && !TERMINAL.has(entry.held.status)) entry.uncertain = true;
		} finally {
			if (epoch === generation) {
				entry.busy = false;
				changed();
			}
		}
	}

	return {
		entries, hidden, merge, refresh, detail, decide,
		view: (id) => heldView(entries.get(id), online, supported),
		supported: (value) => { supported = value === true; changed(); },
		connect: () => { generation++; online = true; loads.clear(); return refresh(); },
		disconnect: () => {
			generation++;
			online = false;
			supported = false;
			loads.clear();
			for (const entry of entries.values()) {
				if (!TERMINAL.has(entry.held.status) && (entry.busy || entry.held.status === "processing")) entry.uncertain = true;
				entry.busy = false;
			}
			changed();
		},
		hide: (id) => {
			const entry = entries.get(id);
			if (!entry || !heldView(entry, online, supported).hide) return false;
			hidden.add(id);
			changed();
			return true;
		},
	};
}

export function createAllowedValues(fetcher, changed = () => {}) {
	const state = { revision: -1, values: [], online: false, busy: false, loading: false, error: "", notice: "", ready: false };
	let generation = 0;
	let read = 0;
	let wanted = -1;
	async function refresh() {
		if (!state.online) return;
		const epoch = generation;
		const request = ++read;
		state.loading = true;
		state.error = "";
		state.notice = "";
		changed();
		try {
			const response = await fetcher(ALLOWED_PATH, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
			const body = await response.json();
			if (epoch !== generation || request !== read) return;
			if (!response.ok || !Number.isSafeInteger(body.revision) || !Array.isArray(body.values)) throw new Error("list_unavailable");
			if (body.revision >= state.revision && body.revision >= wanted) {
				state.revision = body.revision;
				state.values = body.values;
				state.ready = true;
			} else state.error = "목록이 변경됐습니다. 다시 확인하세요.";
		} catch {
			if (epoch === generation && request === read) state.error = "허용 값을 확인하지 못했습니다. 다시 시도하세요.";
		} finally {
			if (epoch === generation && request === read) {
				state.loading = false;
				changed();
			}
		}
	}
	return {
		state, refresh,
		connect: () => { generation++; state.online = true; return refresh(); },
		disconnect: () => {
			generation++; state.online = false; state.busy = false; state.loading = false; state.ready = false; changed();
		},
		updated: (revision) => {
			if (revision <= Math.max(wanted, state.revision)) return;
			wanted = revision;
			void refresh();
		},
		remove: async (id = null) => {
			if (!state.online || state.busy || state.loading || !state.ready || state.error) return;
			state.busy = true;
			state.error = "";
			const epoch = generation;
			changed();
			try {
				const response = await fetcher(id === null ? ALLOWED_PATH : `${ALLOWED_PATH}/${encodeURIComponent(id)}`, {
					method: "DELETE", headers: { "content-type": "application/json" },
					body: JSON.stringify({ expectedRevision: state.revision }), signal: AbortSignal.timeout(30_000),
				});
				const body = await response.json();
				if (epoch !== generation) return;
				if (!response.ok) throw new Error("delete_unconfirmed");
				wanted = Math.max(wanted, body.revision);
				await refresh();
			} catch {
				if (epoch === generation) state.error = "삭제 결과를 확인하지 못했습니다. 목록을 다시 확인하세요. 삭제를 자동 반복하지 않습니다.";
			} finally {
				if (epoch === generation) { state.busy = false; changed(); }
			}
		},
		/** One PATCH against the shown revision. Resolves true only when the server applied it; 409 and 404 re-read the newest list. */
		setScope: async (id, repo) => {
			// ready implies online: disconnect clears it, and a read applies it only inside its own generation.
			if (!state.ready || state.busy || state.loading || state.error) return false;
			state.busy = true;
			state.notice = "";
			const epoch = generation;
			changed();
			try {
				const response = await fetcher(`${ALLOWED_PATH}/${encodeURIComponent(id)}`, {
					method: "PATCH", headers: { "content-type": "application/json" },
					body: JSON.stringify({ expectedRevision: state.revision, scopes: scopesFor(repo) }), signal: AbortSignal.timeout(30_000),
				});
				const body = await response.json();
				if (epoch !== generation) return false;
				if (response.status === 400) {
					state.notice = `서버가 거부했습니다: ${body?.error ?? "scopes_invalid"} (자동 항목과 같은 값이거나 쓸 수 없는 범위입니다)`;
					return false;
				}
				const stale = response.status === 409 || response.status === 404;
				if (!response.ok && !stale) throw new Error("scope_unconfirmed");
				if (Number.isSafeInteger(body?.revision)) wanted = Math.max(wanted, body.revision);
				await refresh();
				if (stale && epoch === generation) state.notice = "다른 곳에서 목록이 바뀌어 반영하지 않았습니다. 최신 목록을 다시 읽었습니다.";
				return response.ok;
			} catch {
				if (epoch === generation) state.error = "저장소 허용 변경 결과를 확인하지 못했습니다. 목록을 다시 확인하세요. 변경을 자동 반복하지 않습니다.";
				return false;
			} finally {
				if (epoch === generation) { state.busy = false; changed(); }
			}
		},
	};
}

/** Whether a remembered value also passes the repository scan; a row saved without scopes carries the transport default only. */
export function repoAllowed(value) {
	return Array.isArray(value.scopes) && value.scopes.includes("repo");
}

/** The scopes the toggle writes: on adds "repo" beside the transport default, off returns to the default alone. */
export function scopesFor(repo) {
	return repo ? ["transport", "repo"] : ["transport"];
}

/** The repository scan's term normalization (src/security/terms.ts normalizeTerm), so the screen judges like the export. */
const normalizeTerm = (value) => value.normalize("NFC").toLowerCase();

/**
 * Why this value's repository toggle stays disabled, or "" when it may switch. The judgment is the export's
 * (src/security-baseline.ts isAutomaticBaselineValue): the home path and the account name stay protected, and an
 * unread automatic list fails closed.
 */
export function repoScopeBlock(value, auto) {
	if (!auto) return "보안 기준의 자동 항목을 아직 읽지 못해 저장소 허용을 바꿀 수 없습니다. 아래 보안 기준 목록을 확인하세요.";
	const normalized = normalizeTerm(value.trim());
	if (normalized === normalizeTerm(auto.home) || normalized === normalizeTerm(auto.user)) {
		return "자동 항목(홈 폴더 경로·계정 이름)과 같은 값이라 저장소 허용을 켤 수 없습니다. 저장소 검사는 이 값을 계속 찾습니다.";
	}
	return "";
}

/** The screen's words for a server rejection; the raw reason stays beside them. */
const TERM_REJECTIONS = { empty: "빈 값입니다", too_short: "3글자보다 짧습니다", loopback: "루프백 주소처럼 검사에서 제외되는 값입니다" };

/**
 * The repository baseline of this installation: its terms, the read-only automatic items and the exported file's state.
 * Terms share the allowed values' revision, so a stale write gets 409 and re-reads instead of retrying on top of it.
 */
export function createSecurityBaseline(fetcher, changed = () => {}) {
	const state = {
		revision: -1, terms: [], auto: null, exportedAt: null, exportError: null,
		online: false, busy: false, loading: false, error: "", notice: "", ready: false,
	};
	let generation = 0;
	let read = 0;
	let wanted = -1;
	async function refresh() {
		if (!state.online) return;
		const epoch = generation;
		const request = ++read;
		state.loading = true;
		state.error = "";
		state.notice = "";
		changed();
		try {
			const response = await fetcher(BASELINE_PATH, { cache: "no-store", signal: AbortSignal.timeout(30_000) });
			const body = await response.json();
			if (epoch !== generation || request !== read) return;
			if (!response.ok || !Number.isSafeInteger(body.revision) || !Array.isArray(body.terms)) throw new Error("list_unavailable");
			if (body.revision >= state.revision && body.revision >= wanted) {
				state.revision = body.revision;
				state.terms = body.terms;
				state.auto = body.auto ?? null;
				state.exportedAt = body.exportedAt ?? null;
				state.exportError = body.exportError ?? null;
				state.ready = true;
			} else state.error = "목록이 변경됐습니다. 다시 확인하세요.";
		} catch {
			if (epoch === generation && request === read) state.error = "보안 기준을 확인하지 못했습니다. 다시 시도하세요.";
		} finally {
			if (epoch === generation && request === read) {
				state.loading = false;
				changed();
			}
		}
	}
	/** One write against the shown revision. Resolves true only when the server applied it; 409 and 404 re-read the newest list. */
	async function write(path, method, payload, unconfirmed) {
		// ready implies online: disconnect clears it, and a read applies it only inside its own generation.
		if (!state.ready || state.busy || state.loading || state.error) return false;
		state.busy = true;
		state.notice = "";
		const epoch = generation;
		changed();
		try {
			const response = await fetcher(path, {
				method, headers: { "content-type": "application/json" },
				body: JSON.stringify({ ...payload, expectedRevision: state.revision }), signal: AbortSignal.timeout(30_000),
			});
			const body = await response.json();
			if (epoch !== generation) return false;
			if (response.status === 400) {
				state.notice = body?.error === "term_duplicate" ? "이미 기준에 있는 값입니다."
					: `서버가 거부했습니다: ${body?.reason ?? body?.error} (${TERM_REJECTIONS[body?.reason] ?? "기준에 넣을 수 없는 값입니다"})`;
				return false;
			}
			const stale = response.status === 409 || response.status === 404;
			if (!response.ok && !stale) throw new Error("write_unconfirmed");
			if (Number.isSafeInteger(body?.revision)) wanted = Math.max(wanted, body.revision);
			await refresh();
			if (stale && epoch === generation) state.notice = "다른 곳에서 목록이 바뀜어 반영하지 않았습니다. 최신 목록을 다시 읽었습니다.";
			return response.ok;
		} catch {
			if (epoch === generation) state.error = unconfirmed;
			return false;
		} finally {
			if (epoch === generation) { state.busy = false; changed(); }
		}
	}
	return {
		state, refresh,
		connect: () => { generation++; state.online = true; return refresh(); },
		disconnect: () => {
			generation++; state.online = false; state.busy = false; state.loading = false; state.ready = false; changed();
		},
		updated: (revision) => {
			if (revision <= Math.max(wanted, state.revision)) return;
			wanted = revision;
			void refresh();
		},
		add: async (value) => {
			const term = typeof value === "string" ? value.trim() : "";
			if (term === "") {
				state.notice = "추가할 값을 입력하세요.";
				changed();
				return false;
			}
			return write(BASELINE_PATH, "POST", { value: term }, "추가 결과를 확인하지 못했습니다. 목록을 다시 확인하세요. 추가를 자동 반복하지 않습니다.");
		},
		remove: (id) => write(`${BASELINE_PATH}/${encodeURIComponent(id)}`, "DELETE", {},
			"삭제 결과를 확인하지 못했습니다. 목록을 다시 확인하세요. 삭제를 자동 반복하지 않습니다."),
	};
}
