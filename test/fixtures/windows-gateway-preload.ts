// Bug 986: a gateway on a Mac takes the Windows branches (win-platform-preload.ts). A Mac has no Windows kernel, so this one answers the one
// question a gateway without heavy commands of its own has: every process has run for long, so the pid of a heavy slot is its owner's.
import { readFileSync } from "node:fs";
import "./win-platform-preload.ts";

Bun.plugin({ name: "windows-kernel", setup(build) {
	build.onLoad({ filter: /\/src\/runtime\/windows-kernel\.ts$/ }, ({ path }) => ({
		contents: `${readFileSync(path, "utf8")}\nkernel = { process: () => ({ start: 0n }) } as unknown as WindowsKernel;\n`, loader: "ts",
	}));
} });
