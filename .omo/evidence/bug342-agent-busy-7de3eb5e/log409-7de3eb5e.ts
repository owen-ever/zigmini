const real = globalThis.fetch;
const logged = async (...args: Parameters<typeof fetch>): Promise<Response> => {
	const response = await real(...args);
	if (response.status === 409) console.error(`BODY409 ${String(args[0]).replace(/^https?:\/\/[^/]+/, "")} ${await response.clone().text()}`);
	return response;
};
globalThis.fetch = Object.assign(logged, real) as typeof fetch;
