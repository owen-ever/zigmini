export function isolatedQ03Environment(inherited: Readonly<Record<string, string | undefined>>): Record<string, string> {
	const result: Record<string, string> = {};
	for (const key of ["PATH", "USER", "LOGNAME", "SHELL", "TMPDIR", "LANG"]) {
		const value = inherited[key];
		if (typeof value === "string") result[key] = value;
	}
	return result;
}
