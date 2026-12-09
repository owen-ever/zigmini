const c = await import(`${process.argv[2]}/src/agent/tool-catalog.ts`);
console.log("AGENT_TOOLS", c.AGENT_TOOLS.length, c.AGENT_TOOLS.map((t: any) => t.name).join(","));
console.log("OWNER_GRANT_TOOLS", c.OWNER_GRANT_TOOLS.length, c.OWNER_GRANT_TOOLS.map((t: any) => t.name).join(","));
const probe = (k: any) => JSON.stringify(k) + " -> " + c.policyExclusion(k);
for (const name of ["computer", "omo_browser_bridge", "omo_desktop_toolkit", "Computer", "zgw_aside", "read"]) {
	console.log("builtin", probe({ sourceKind: "builtin", ownerId: "engine", originalName: name }));
}
for (const k of [{ sourceKind: "extension", ownerId: "someext", originalName: "computer" }, { sourceKind: "gateway", ownerId: "zgw", originalName: "omo_desktop_toolkit" },
	{ sourceKind: "mcp", ownerId: "srv", originalName: "computer" }, { sourceKind: "builtin", ownerId: "other-owner", originalName: "omo_browser_bridge" }]) console.log("variant", probe(k));
const rows = c.toolContract().filter((r: any) => ["computer", "omo_browser_bridge", "omo_desktop_toolkit"].includes(r.name));
console.log(JSON.stringify(rows.map((r: any) => ({ n: r.name, route: r.route, ownerGrantable: r.ownerGrantable, requestable: r.requestable, adapterReady: r.adapterReady }))));
