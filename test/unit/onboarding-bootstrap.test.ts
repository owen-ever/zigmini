import { test } from "bun:test";
import { hasStartupOnboardingBootstrap } from "../fixtures/onboarding.ts";
import { GUARDS } from "./onboarding-bootstrap.guards.ts";

for (const guard of GUARDS) test(guard.name, () => guard.run(hasStartupOnboardingBootstrap));
