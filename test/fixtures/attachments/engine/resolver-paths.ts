const here = new URL(".", import.meta.url).pathname;
export const secondOwnerExtensions = [`${here}resolver-extension.ts`, `${here}resolver-second-extension.ts`];
