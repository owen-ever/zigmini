import type { InstallKind } from "../runtime/install-kind.ts";

export interface EngineLaunchArgs {
	readonly socket: string;
	readonly sessionDir: string;
	readonly extensions: readonly string[];
}

export interface EngineLaunch extends EngineLaunchArgs {
	readonly home: string;
	readonly kind?: InstallKind;
	readonly bun?: string;
	readonly bin?: string;
	/** An engine folder under <home>/omo to run instead of omo/current (a slot bridge pins its engine at start). */
	readonly engineRoot?: string;
}

export interface EngineAdapter {
	readonly id: string;
	pinnedVersion(pinUrl?: URL): string;
	installDir(home: string, version: string): string;
	binPath(home: string, override?: string): string;
	launchArgs(options: EngineLaunchArgs): string[];
	launchCommand(options: EngineLaunch): string[];
	env(agentDir: string): Record<string, string>;
	supportedThreadSchema(home: string, engineRoot?: string): number;
	smoke(home: string): Promise<void>;
}
