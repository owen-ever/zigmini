export function matchWake(text: string): { command: string } | null;
export function isTripleHey(text: string): boolean;
export function isCancelWord(text: string): boolean;
export function encodeWav(samples: ArrayLike<number>, sampleRate: number): Blob;
