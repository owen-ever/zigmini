import { expect, test } from "bun:test";
import { registerStrings, setLanguage, t } from "../../web/i18n.js";
import mainStrings from "../../web/i18n/main.js";

registerStrings(mainStrings);

async function appFunction(name: string): Promise<string> {
	const source = await Bun.file(new URL("../../web/app.js", import.meta.url)).text();
	const start = source.search(new RegExp(`^function ${name}\\(`, "m"));
	const end = source.indexOf("\n}", start) + 2;
	if (start < 0 || end <= start) throw new Error(`missing complete ${name}`);
	return source.slice(start, end);
}

type Node = { parent: Head | null; className?: string; textContent?: string; dataset: Record<string, string>; readonly isConnected: boolean };
type Head = { children: Node[]; attached: boolean; append(node: Node): void };

function head(): Head {
	return {
		children: [], attached: true,
		append(node) {
			node.parent?.children.splice(node.parent.children.indexOf(node), 1);
			node.parent = this;
			this.children.push(node);
		},
	};
}

test("the newest stored user message shows one read marker; older pages and a cleared list behave", async () => {
	setLanguage("ko");
	const markRead = new Function("readReceipt", "document", "t", `${await appFunction("markRead")}; return markRead;`);
	const document = {
		createElement: (): Node => ({ parent: null, dataset: {}, get isConnected() { return this.parent?.attached === true; } }),
	};
	const readReceipt = { el: null as Node | null, seq: -1 };
	const mark = markRead(readReceipt, document, t) as (body: unknown, seq: unknown) => void;
	const body = (h: Head) => ({ querySelector: (selector: string) => selector === ".msg-head" ? h : null });
	const [first, second, older, fresh] = [head(), head(), head(), head()];

	mark(body(first), 10);
	expect(first.children.map((node) => [node.className, node.textContent])).toEqual([["msg-read", "읽음"]]);
	mark(body(second), 11);
	expect(first.children).toHaveLength(0);
	expect(second.children).toHaveLength(1);
	mark(body(older), 5); // An older history page never takes the marker back.
	mark(body(older), undefined);
	expect(older.children).toHaveLength(0);
	expect(second.children).toHaveLength(1);

	second.attached = false; // The transcript was cleared, e.g. on a conversation switch.
	mark(body(fresh), 3);
	expect(fresh.children).toHaveLength(1);
});
