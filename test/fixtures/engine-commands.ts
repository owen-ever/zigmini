// Bug 829: command lines as ps prints them, for the engine folder `<root>/<version>`. The rollback of an update and the cleanup of old
// engine hosts read the same ones (src/engine/omo-ai.ts engineFile).

const BUN = "/opt/homebrew/bin/bun";
const SENPI = "@code-yeongyu/senpi/dist";

/** Every way an engine, its hosts, its subtasks and its helpers run from the engine folder: seen in ps, or built in the engine's code. */
export function engineCommands(root: string, version: string): Readonly<Record<string, string>> {
	const modules = `${root}/${version}/node_modules`;
	return {
		"the engine of the bridge": `${BUN} ${modules}/${SENPI}/bundle/cli.js --extension ${modules}/omo-ai/plugin --mode rpc --listen unix:///h/run/omo-rpc.sock`,
		"the engine before 5.1.188": `${BUN} ${modules}/${SENPI}/cli.js --extension ${modules}/omo-ai/plugin --mode rpc --listen unix:///h/run/omo-rpc.sock`,
		"the start script of an npm install": `${BUN} ${modules}/omo-ai/bin/omo.js --mode rpc`,
		"the start script by its first line, 5.1.188": `/bin/sh ${modules}/.bin/omo --mode rpc`,
		"the start script by its first line, before 5.1.188": `/usr/bin/env node ${modules}/.bin/omo --mode rpc`,
		"the start script on Node": `node ${modules}/.bin/omo --mode rpc`,
		"a host": `${BUN} ${modules}/${SENPI}/modes/rpc/host-lifecycle.js --socket /h/p-1.sock`,
		"a host of 5.1.188": `${BUN} ${modules}/${SENPI}/bundle/host-supervisor.js --internal-rpc-host-supervisor --socket /h/p-1.sock`,
		"the child of a host": `${BUN} ${modules}/${SENPI}/cli-main.js --mode rpc --multi-session --listen unix:///h/i.sock`,
		"the child of a host of 5.1.188": `${BUN} ${modules}/${SENPI}/bundle/cli.js --mode rpc --multi-session --listen unix:///h/i.sock`,
		"a subtask with a process of its own": `node ${modules}/.bin/senpi --mode rpc --no-extensions`,
		"a subtask without the senpi command": `${BUN} ${modules}/${SENPI}/rpc-entry.js --no-extensions`,
		"a host that got the options of its parent on Bun": `${BUN} --smol --conditions development ${modules}/${SENPI}/bundle/host-supervisor.js --socket /h/p-1.sock`,
		"a host that got the options of its parent on Node": `/usr/local/bin/node --max-old-space-size=8192 --import /h/hook.mjs ${modules}/${SENPI}/cli-main.js --mode rpc`,
		"an engine on the Bun of an npm install": `/h/node_modules/bun/bin/bun.exe ${modules}/omo-ai/bin/omo.js --mode rpc`,
		"an engine on a Bun in a folder with a space": `/Volumes/My Disk/bin/bun ${modules}/omo-ai/bin/omo.js --mode rpc`,
		"an engine started by hand with a Bun near the shell's folder": `node_modules/.bin/bun ${modules}/omo-ai/bin/omo.js --mode rpc`,
		"a helper of the engine": `${BUN} ${modules}/omo-ai/plugin/runtime/lsp-daemon/dist/cli.js daemon`,
		"a program in the engine folder": `${modules}/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude --output-format stream-json`,
	};
}

/** Programs that only have a file of the engine folder among their arguments. */
export function otherCommands(root: string, version: string): Readonly<Record<string, string>> {
	const modules = `${root}/${version}/node_modules`;
	const host = `${modules}/${SENPI}/modes/rpc/host-lifecycle.js`;
	const child = `${modules}/${SENPI}/bundle/cli.js --mode rpc --multi-session`;
	return {
		"a search in the engine folder": `grep -rn socket ${modules}/${SENPI}`,
		"a search in one file": `/usr/bin/grep -n bun ${host}`,
		"an editor": `vim ${host}`,
		"an editor with a second file": `/usr/bin/vim /h/bun ${host}`,
		"a search for the engine's process": `pgrep -f ${child}`,
		"a search for the engine's whole command": `pgrep -f ${BUN} ${child}`,
		"a shell that runs such a search": `sh -c grep ${child}`,
		"the gateway's keeper of commands": `${BUN} /h/generations/3.2.0/host/omo-bridge/command-keeper.ts /h/run/keepers/a.sock ${modules}/@earendil-works/pi-pty/dist/session.js`,
		"a script that reads the engine's file": `node /h/read.mjs ${child}`,
		"a Bun command on the engine's file": `${BUN} build ${child}`,
	};
}
