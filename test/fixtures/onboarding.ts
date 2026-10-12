/**
 * OMO before 5.1.30 (verified on 5.1.19) starts an RPC session with an `omo-onboarding:bootstrap` turn when
 * onboarding is not complete. 5.1.30 has no startup turn; it adds `omo-onboarding:context` to the first prompt.
 */
export function hasStartupOnboardingBootstrap(omoVersion: string): boolean {
	const [major = 0, minor = 0, patch = 0] = omoVersion.split("-")[0]!.split(".").map(Number);
	if (major !== 5) return major < 5;
	if (minor !== 1) return minor < 1;
	return patch < 30;
}
