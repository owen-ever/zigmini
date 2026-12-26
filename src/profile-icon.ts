// Improvement 60: the agent's (Zig's) custom profile icon. One image file in the gateway data directory (gateway-data in
// production, never the repo); the web sends a square PNG/JPEG/WebP and every client shows it instead of the default icon.
// GET works on both ports; PUT and DELETE only on the trusted web port. A change is published as `profile.updated`.
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Envelope, PROTOCOL_VERSION } from "./protocol.ts";
import { replaceFile } from "./runtime/replace-file.ts";

export const PROFILE_ICON_PATH = "/api/profile/icon";
export const ICON_MAX_BYTES = 1024 * 1024;
export const ICON_FILE = "profile-icon";

export type IconType = "image/png" | "image/jpeg" | "image/webp";
export type IconError = "icon_empty" | "icon_too_large" | "icon_type";

/** The image type from the file's first bytes; the request's content-type is not trusted. Null for anything else. */
export function sniffIconType(bytes: Uint8Array): IconType | null {
	const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
	if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
	if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
	if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
	return null;
}

export function validateIcon(bytes: Uint8Array): { readonly type: IconType } | { readonly error: IconError } {
	if (bytes.length === 0) return { error: "icon_empty" };
	if (bytes.length > ICON_MAX_BYTES) return { error: "icon_too_large" };
	const type = sniffIconType(bytes);
	return type ? { type } : { error: "icon_type" };
}

export interface StoredIcon {
	readonly bytes: Uint8Array<ArrayBuffer>;
	readonly type: IconType;
	/** Changes with the content; clients put it in the icon URL so a browser cache never shows an old image. */
	readonly version: string;
}

/** The icon file in [dir], read once and cached. */
export class ProfileIcon {
	private readonly file: string;
	private cached: StoredIcon | null | undefined;

	constructor(dir: string) {
		this.file = join(dir, ICON_FILE);
	}

	current(): StoredIcon | null {
		if (this.cached !== undefined) return this.cached;
		const bytes = existsSync(this.file) ? new Uint8Array(readFileSync(this.file)) : null;
		const type = bytes ? sniffIconType(bytes) : null;
		this.cached = bytes && type ? { bytes, type, version: iconVersion(bytes) } : null;
		return this.cached;
	}

	version(): string | null {
		return this.current()?.version ?? null;
	}

	save(bytes: Uint8Array<ArrayBuffer>): { readonly version: string } | { readonly error: IconError } {
		const checked = validateIcon(bytes);
		if ("error" in checked) return checked;
		const temp = `${this.file}.tmp`;
		writeFileSync(temp, bytes);
		replaceFile(temp, this.file);
		this.cached = { bytes, type: checked.type, version: iconVersion(bytes) };
		return { version: this.cached.version };
	}

	/** Back to the default icon. False when no custom icon was set. */
	reset(): boolean {
		const had = this.current() !== null;
		rmSync(this.file, { force: true });
		this.cached = null;
		return had;
	}
}

function iconVersion(bytes: Uint8Array): string {
	return Bun.hash(bytes).toString(36);
}

export type ProfileUpdated<P> = Envelope<"profile.updated", P & { agentIcon: string | null }>;

export interface ProfileIconDeps<P> {
	readonly icon: ProfileIcon;
	/** The rest of the profile (nickname, agentName), sent with the icon version in `profile.updated`. */
	readonly profile: () => P;
	readonly publish: (envelope: ProfileUpdated<P>) => void;
}

export function profileUpdated<P>(data: P & { agentIcon: string | null }, now = new Date()): ProfileUpdated<P> {
	return { v: PROTOCOL_VERSION, id: `s${now.getTime().toString(36)}`, ts: now.toISOString(), conv: "*", type: "profile.updated", data };
}

/** GET, PUT (raw image body) and DELETE /api/profile/icon; null for other paths. */
export async function handleProfileIcon<P extends object>(req: Request, url: URL, trusted: boolean, deps: ProfileIconDeps<P>): Promise<Response | null> {
	if (url.pathname !== PROFILE_ICON_PATH) return null;
	if (req.method === "GET") {
		const icon = deps.icon.current();
		if (!icon) return Response.json({ error: "no_custom_icon" }, { status: 404 });
		return new Response(icon.bytes, { headers: { "content-type": icon.type, "cache-control": "private, max-age=31536000, immutable" } });
	}
	if (req.method !== "PUT" && req.method !== "DELETE") return Response.json({ error: "method_not_allowed" }, { status: 405 });
	if (!trusted) return Response.json({ error: "forbidden" }, { status: 403 });
	if (req.method === "PUT") {
		if (Number(req.headers.get("content-length") ?? 0) > ICON_MAX_BYTES) return Response.json({ error: "icon_too_large" }, { status: 413 });
		const saved = deps.icon.save(new Uint8Array(await req.arrayBuffer()));
		if ("error" in saved) return Response.json({ error: saved.error }, { status: saved.error === "icon_too_large" ? 413 : 415 });
	} else {
		deps.icon.reset();
	}
	const data = { ...deps.profile(), agentIcon: deps.icon.version() };
	deps.publish(profileUpdated(data));
	return Response.json(data);
}
