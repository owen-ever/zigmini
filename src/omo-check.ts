import { timingSafeEqual } from "node:crypto";
import { isAbsolute, join } from "node:path";
import { omoCheckInstructions } from "./omo-check-instructions.ts";
import { OMO_CHECK_BASELINE, OMO_CHECK_VERSION } from "./omo-check-policy.ts";
import type { Store } from "./store.ts";

interface OmoCheckOptions {
	/** Fixed host repository path, configured by the operator, never supplied in the HTTP request. */
	readonly cwd: string;
	readonly sessionDir: string;
	readonly token: string;
	readonly dispatch: (workId: string) => void;
}

/** Narrow trusted scheduler admission; never impersonates a live main session. */
export class OmoCheckScheduler {
	constructor(private readonly store: Store, private readonly options: OmoCheckOptions) {}

	async handle(req: Request, trusted: boolean): Promise<Response> {
		if (!trusted) return Response.json({ error: "not_found" }, { status: 404 });
		if (req.headers.has("origin")) return Response.json({ error: "forbidden_origin" }, { status: 403 });
		const actual = Buffer.from(req.headers.get("authorization") ?? "");
		const expected = Buffer.from(`Bearer ${this.options.token}`);
		if (!this.options.token || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
			return Response.json({ error: "unauthorized" }, { status: 401 });
		}
		if (req.method === "GET") {
			return Response.json({
				lastAttemptedVersion: this.store.getSetting("omo-check.last-attempted-version") ?? OMO_CHECK_BASELINE,
			});
		}
		if (req.method !== "POST") return Response.json({ error: "method_not_allowed" }, { status: 405 });
		const body: unknown = await req.json().catch(() => null);
		if (typeof body !== "object" || body === null || Array.isArray(body)
			|| !("version" in body) || typeof body.version !== "string"
			|| !OMO_CHECK_VERSION.test(body.version)
			|| !("checkedAt" in body) || typeof body.checkedAt !== "string"
			|| !Number.isFinite(Date.parse(body.checkedAt))
			|| Object.keys(body).some((key) => key !== "version" && key !== "checkedAt")) {
			return Response.json({ error: "invalid_omo_check" }, { status: 400 });
		}
		if (!isAbsolute(this.options.cwd) || !this.store.getConversation("main")) {
			return Response.json({ error: "omo_check_not_configured" }, { status: 503 });
		}
		const version = body.version;
		const result = this.store.createOmoCheck(version, {
			ownerConv: "main",
			title: `OMO ${version} 검증`,
			goal: `OMO ${version} 후보 패치와 교체 가능 여부 검증 (운영 교체 금지)`,
			cwd: this.options.cwd,
			sessionPath: join(this.options.sessionDir, `zgw-omo-check-${version}.jsonl`),
			requestKey: `omo-check:${version}`,
			sourceSessionPath: "/internal/omo-check",
			payload: {
				automation: "omo-check",
				version,
				checkedAt: body.checkedAt,
				instructions: omoCheckInstructions(version, body.checkedAt),
			},
		});
		// The transaction is committed first. Normal WorkRouter recovery owns pending/unknown delivery.
		if (result.outcome === "started" && result.workId !== null) this.options.dispatch(result.workId);
		return Response.json(result);
	}
}
