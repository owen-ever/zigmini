import { beforeEach, expect, test } from "bun:test";
import { setLanguage } from "../../web/i18n.js";
import * as icon from "../../src/profile-icon.ts";
import {
	AGENT_ICON_KEY, agentIconUrl, DEFAULT_AGENT_ICON, ICON_MAX_BYTES, ICON_TYPES, iconFileProblem, readAgentIcon, squareCrop, writeAgentIcon,
} from "../../web/agent-icon.js";
import { GUARDS } from "./profile-icon.guards.ts";

beforeEach(() => setLanguage("ko"));

for (const guard of GUARDS) test(`improvement 60 guard: ${guard.name}`, () => guard.run(icon));

test("the web and the gateway accept the same image types and size", () => {
	expect(ICON_MAX_BYTES).toBe(icon.ICON_MAX_BYTES);
	expect([...ICON_TYPES]).toEqual(["image/png", "image/jpeg", "image/webp"]);
});

test("the web picks the default icon without a version and a cache-busting gateway URL with one", () => {
	expect(agentIconUrl(null)).toBe(DEFAULT_AGENT_ICON);
	expect(agentIconUrl("")).toBe(DEFAULT_AGENT_ICON);
	expect(agentIconUrl(undefined)).toBe(DEFAULT_AGENT_ICON);
	expect(agentIconUrl("k3x9")).toBe("/api/profile/icon?v=k3x9");
	expect(agentIconUrl("a b")).toBe("/api/profile/icon?v=a%20b");
});

test("the web refuses a file of another type or over 1 MB before cropping it", () => {
	expect(iconFileProblem({ type: "image/png", size: ICON_MAX_BYTES })).toBeNull();
	expect(iconFileProblem({ type: "image/webp", size: 10 })).toBeNull();
	expect(iconFileProblem({ type: "image/jpeg", size: ICON_MAX_BYTES + 1 })).toContain("1MB");
	expect(iconFileProblem({ type: "image/gif", size: 10 })).toContain("PNG, JPEG, WebP");
	expect(iconFileProblem({ type: "image/svg+xml", size: 10 })).toContain("PNG, JPEG, WebP");
	expect(iconFileProblem(null)).toContain("PNG, JPEG, WebP");
});

test("the web crops the largest centered square", () => {
	expect(squareCrop(400, 300)).toEqual({ sx: 50, sy: 0, size: 300 });
	expect(squareCrop(300, 401)).toEqual({ sx: 0, sy: 50, size: 300 });
	expect(squareCrop(256, 256)).toEqual({ sx: 0, sy: 0, size: 256 });
});

test("the web caches the icon version for the first paint and forgets it on reset", () => {
	const saved = new Map<string, string>();
	const storage = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => void saved.set(key, value),
		removeItem: (key: string) => void saved.delete(key),
	};
	expect(readAgentIcon(storage)).toBeNull();
	expect(writeAgentIcon(storage, "v1")).toBe("v1");
	expect(saved.get(AGENT_ICON_KEY)).toBe("v1");
	expect(readAgentIcon(storage)).toBe("v1");
	expect(writeAgentIcon(storage, null)).toBeNull();
	expect(saved.has(AGENT_ICON_KEY)).toBe(false);
	expect(readAgentIcon(storage)).toBeNull();
});
