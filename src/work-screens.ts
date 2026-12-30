export interface Screen { send(text: string): unknown }

/** Work 5417268e: which screens show which work. A work nobody looks at sends nothing. */
export class WorkScreens {
	private readonly screens = new Map<string, Set<Screen>>();

	show(workId: string, screen: Screen): void {
		this.screens.set(workId, (this.screens.get(workId) ?? new Set()).add(screen));
	}

	/** The screen closed this work, or went away and with it all of them. */
	leave(screen: Screen, workId?: string): void {
		for (const [id, screens] of this.screens) {
			if ((workId === undefined || id === workId) && screens.delete(screen) && screens.size === 0) this.screens.delete(id);
		}
	}

	shown(workId: string): boolean {
		return this.screens.has(workId);
	}

	works(): string[] {
		return [...this.screens.keys()];
	}

	/** To every screen that shows the work, or to `only` when it still does. */
	send(workId: string, text: string, only?: Screen): void {
		for (const screen of this.screens.get(workId) ?? []) if (only === undefined || screen === only) screen.send(text);
	}
}
