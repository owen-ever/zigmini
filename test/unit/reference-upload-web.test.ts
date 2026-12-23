import { expect, test } from "bun:test";
import { registerStrings, t } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";
import { addReference, clearReferences, createReferences, inputData, plannedImages, referenceSeqs } from "../../web/reference.js";
import { withMode } from "../../web/sendmode.js";

// app.js functions read their texts through the UI-language dictionary.
registerStrings(mainStrings);

async function appFunctions(names: readonly string[]): Promise<string> {
	const source = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	return names.map((name) => {
		const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, "m"));
		const end = source.indexOf("\n}", start) + 2;
		if (start < 0 || end <= start) throw new Error(`missing complete ${name}`);
		return source.slice(start, end);
	}).join("\n");
}

test("adding files while an upload is in flight cannot exceed the reference image bound", async () => {
	const functions = await appFunctions(["addAttachments", "sendWithImages"]);
	const files = ["one", "two", "three", "four"].map((name) => new File(["fixture"], `${name}.png`, { type: "image/png" }));
	const attach = { busy: false, items: files.slice(0, 3).map((file) => ({ file, url: file.name })) };
	const refs = { state: createReferences() };
	addReference(refs.state, "main", { seq: 1, role: "user", text: "", images: ["source.png"] });
	const entered = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const uploaded: string[] = [];
	const sent: unknown[] = [];
	const context = {
		t,
		attach, refs, MAX_ATTACH: 4,
		state: { current: "main", sessionTransitions: new Set<string>() },
		els: { input: { value: "draft", style: { height: "" }, focus() {} } },
		URL: { createObjectURL: (file: File) => file.name, revokeObjectURL() {} },
		renderTray() {}, renderReferences() {}, scrollToBottom() {}, systemLine() {},
		referenceSeqs, clearReferences, inputData, withMode,
		uploadImage: async (file: File) => {
			uploaded.push(file.name);
			entered.resolve();
			await release.promise;
			return file.name;
		},
		send: (frame: unknown) => { sent.push(frame); return true; },
	};
	const hooks: { addAttachments(files: File[]): void; sendWithImages(text: string): Promise<void> } =
		new Function(...Object.keys(context), `${functions}; return {addAttachments, sendWithImages};`)(...Object.values(context));
	const sending = hooks.sendWithImages("draft");
	try {
		await entered.promise;
		hooks.addAttachments(files.slice(3)); // File picker, paste and drop all use this admission path.
		expect(attach.items).toHaveLength(3);
		expect(plannedImages(refs.state, attach.items.length)).toBe(4);
	} finally {
		release.resolve();
		await sending;
	}
	expect(uploaded).toEqual(["one.png", "two.png", "three.png"]);
	expect(sent).toEqual([{
		type: "input.text", conv: "main",
		data: { text: "draft", images: ["one.png", "two.png", "three.png"], references: [1] },
	}]);
}, 5000);

test("prepared file bytes above the injected small limit are refused before HTTP, while equality uses raw multipart", async () => {
	const requests: Request[] = [];
	const context = {
		t,
		MAX_UPLOAD_BYTES: 8,
		prepareImage: async (file: File) => file,
		fetch: async (path: string, init: RequestInit) => {
			requests.push(new Request(`http://fixture${path}`, init));
			return Response.json({ name: "stored.png" });
		},
	};
	const uploadImage: (file: File) => Promise<string> =
		new Function(...Object.keys(context), `${await appFunctions(["uploadImage"])}; return uploadImage;`)(...Object.values(context));
	await expect(uploadImage(new File([new Uint8Array(9)], "too-big.gif", { type: "image/gif" }))).rejects.toThrow();
	expect(requests).toHaveLength(0);

	const bytes = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 255]);
	expect(await uploadImage(new File([bytes], "equal.png", { type: "image/png" }))).toBe("stored.png");
	const request = requests[0];
	if (!request) throw new Error("missing upload request");
	const bodyBytes = new Uint8Array(await request.clone().arrayBuffer());
	const form = await request.formData();
	expect([...form.keys()]).toEqual(["image"]);
	const image = form.get("image");
	if (!(image instanceof File)) throw new Error("missing multipart image");
	expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);
	expect(bodyBytes.byteLength).toBeGreaterThan(bytes.byteLength);
	expect(bodyBytes.byteLength - bytes.byteLength).toBeLessThan(64 * 1024);
});

test.each(["json", "html", "network"].flatMap((kind) => [1, 2].map((at) => ({ kind, at }))))(
	"upload refusal %j retains the entire composition and sends no text frame",
	async ({ kind, at }) => {
		const files = ["one", "two"].map((name) => new File([new Uint8Array(3)], `${name}.png`, { type: "image/png" }));
		const attach = { busy: false, items: files.map((file) => ({ file, url: file.name })) };
		const originalItems = [...attach.items];
		const refs = { state: createReferences() };
		addReference(refs.state, "main", { seq: 1, role: "assistant", text: "source", images: [] });
		const sent: unknown[] = [];
		const messages: string[] = [];
		const input = { value: "preserved draft", style: { height: "" } };
		let requests = 0;
		const context = {
		t,
			MAX_UPLOAD_BYTES: 8, attach, refs, els: { input },
			state: { current: "main", sessionTransitions: new Set<string>() },
			referenceSeqs, clearReferences, inputData, withMode,
			renderTray() {}, renderReferences() {}, scrollToBottom() {},
			systemLine: (message: string) => messages.push(message),
			URL: { revokeObjectURL() {} },
			prepareImage: async (file: File) => file,
			fetch: async () => {
				requests++;
				if (requests !== at) return Response.json({ name: `stored-${requests}.png` });
				if (kind === "network") throw new TypeError("fixture disconnected");
				return kind === "json" ? Response.json({ error: "too_large" }, { status: 413 })
					: new Response("<html>request too large</html>", { status: 413, headers: { "content-type": "text/html" } });
			},
			send: (frame: unknown) => { sent.push(frame); return true; },
		};
		const sendWithImages: (text: string) => Promise<void> = new Function(...Object.keys(context),
			`${await appFunctions(["uploadImage", "sendWithImages"])}; return sendWithImages;`)(...Object.values(context));

		await sendWithImages(input.value);

		expect(requests).toBe(at);
		expect(sent).toEqual([]);
		expect(attach.items).toEqual(originalItems);
		expect(referenceSeqs(refs.state)).toEqual([1]);
		expect(input.value).toBe("preserved draft");
		expect(attach.busy).toBe(false);
		expect(refs.state.locked).toBe(false);
		expect(messages).toHaveLength(1);
		expect(messages[0]).not.toContain("<html>");
		if (kind !== "network") expect(messages[0]).toContain("413");
	},
);
