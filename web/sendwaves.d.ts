/**
 * Fills the wave slot (`.waves`) of each pill of the group, and stops the pills' pictures while the page is covered (class `away`).
 * The answer gives the water of the two pills new starts, drawn with `random` (0 up to but not 1); call it while the group is closed.
 */
export function mountWaves(group: HTMLElement, random: () => number): () => void;
