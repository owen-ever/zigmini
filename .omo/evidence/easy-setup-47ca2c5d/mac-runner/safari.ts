// Work 47ca2c5d: asks Safari through WebDriver what stands on each page (see safari.sh). Usage: bun safari.ts <folder for the pictures>
const out = process.argv[2]!;
const call = async (method: string, path: string, body?: unknown) => {
	const reply = await fetch(`http://127.0.0.1:4444${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
	const { value } = await reply.json() as { value: never };
	if (!reply.ok) throw new Error(JSON.stringify(value).slice(0, 400));
	return value as unknown;
};
const { sessionId } = await call("POST", "/session", { capabilities: { alwaysMatch: { browserName: "safari" } } }) as { sessionId: string };
const at = `/session/${sessionId}`;
const run = (script: string) => call("POST", `${at}/execute/sync`, { script, args: [] });
const PAGES = [["plain", "http://127.0.0.1:9201/plain"], ["old-first", "http://127.0.0.1:9202/first"], ["old-setup", "http://127.0.0.1:9202/setup"], ["new-first", "http://127.0.0.1:9201/first"], ["new-setup", "http://127.0.0.1:9201/setup"]] as const;
for (const [name, url] of PAGES) {
	try {
		await call("POST", `${at}/url`, { url });
		await Bun.sleep(6_000);
		const facts = await run(`return { ready: document.readyState, words: document.body.innerText.replace(/\\s+/g, " ").slice(0, 200), count: document.body.innerText.length, html: getComputedStyle(document.documentElement).visibility + " " + getComputedStyle(document.documentElement).opacity,
			body: getComputedStyle(document.body).visibility + " " + getComputedStyle(document.body).opacity + " " + getComputedStyle(document.body).color, fonts: document.fonts.status + " " + [...document.fonts].map((f) => f.family + ":" + f.status).join(","), guide: document.documentElement.getAttribute("data-guide"), size: innerWidth + "x" + innerHeight }`);
		await Bun.write(`${out}/safari-${name}.png`, Buffer.from(await call("GET", `${at}/screenshot`) as string, "base64"));
		await Bun.$`screencapture -x ${out}/screen-${name}.png`.quiet();
		console.log(`PAGE ${name} ${JSON.stringify(facts)}`);
	} catch (error) { console.log(`PAGE ${name} failed: ${String(error).slice(0, 400)}`); }
}
await call("DELETE", at);
