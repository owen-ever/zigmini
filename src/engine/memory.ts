/** The engine puts a session's memories into its instructions between marks that name their store; null without them. */
export function memoryStoreId(systemPrompt: string): string | null {
	return systemPrompt.match(/^<!-- senpi-memory:([^:/\\\r\n]+):begin -->$[\s\S]*^<!-- senpi-memory:\1:end -->$/m)?.[1] ?? null;
}
