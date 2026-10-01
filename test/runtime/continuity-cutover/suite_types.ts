export type CaseName = "retirement" | "eaddrinuse" | "replacement";

export type CliOptions = {
	readonly configPath: string;
	readonly outputPath: string;
	readonly selectedCases: readonly CaseName[];
	readonly help: boolean;
};

export type RegisteredFixture = {
	readonly root: string;
	readonly marker: string;
	readonly labels: readonly string[];
};

export type CommandResult = {
	readonly code: number;
	readonly stdout: string;
	readonly stderr: string;
};

export type CleanupResult = {
	readonly actions: readonly string[];
	readonly processesAbsent: boolean;
	readonly runtimeAbsent: boolean;
};

export type RuntimeModules = {
	readonly actual: Readonly<Record<string, unknown>>;
	readonly fixturePath: string;
	readonly registeredFixtures: () => readonly RegisteredFixture[];
	readonly cleanupOwned: (
		marker: string,
		root: string,
		removeJobs: () => void,
		preserveRuntime?: boolean,
	) => Promise<CleanupResult>;
	readonly ownedProcesses: (marker: string) => readonly unknown[];
	readonly command: (
		argv: readonly string[],
		options?: { readonly check?: boolean; readonly env?: Readonly<Record<string, string>> },
	) => CommandResult;
	readonly cases: Readonly<Record<CaseName, () => Promise<Readonly<Record<string, unknown>>>>>;
};

export type SerializedError = {
	readonly name: string;
	readonly message: string;
	readonly stack?: string;
};

export type CleanupAudit = {
	readonly root: string;
	readonly marker: string;
	readonly labels: readonly string[];
	readonly diagnosticPath?: string;
	readonly cleanup?: CleanupResult;
	readonly errors: readonly SerializedError[];
};

export type CaseReport = {
	readonly case: CaseName;
	readonly startedAt: string;
	readonly endedAt: string;
	readonly status: "passed" | "failed";
	readonly outcome?: Readonly<Record<string, unknown>>;
	readonly error?: SerializedError;
	readonly cleanupAudit: readonly CleanupAudit[];
};

export type SuiteReport = {
	readonly startedAt: string;
	readonly endedAt: string;
	readonly status: "passed" | "failed" | "interrupted";
	readonly interruptedBy: NodeJS.Signals | null;
	readonly configPath: string;
	readonly outputPath: string;
	readonly selectedCases: readonly CaseName[];
	readonly provenance: {
		readonly actual: Readonly<Record<string, unknown>>;
		readonly fixturePath: string;
	};
	readonly cases: readonly CaseReport[];
	readonly finalCleanupAudit: readonly CleanupAudit[];
	readonly setupError?: SerializedError;
	readonly cleanupErrors: readonly SerializedError[];
};
