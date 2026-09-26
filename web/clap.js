export const CLAP_DEFAULTS = {
	minPeak: 0.15,
	floorRatio: 8,
	decayRatio: 0.3,
	maxClapMs: 120,
	minGapMs: 150,
	maxGapMs: 700,
	refractoryMs: 1200,
	floorAlpha: 0.05,
};

export class ClapDetector {
	constructor(options = {}) {
		this.o = { ...CLAP_DEFAULTS, ...options };
		this.floor = 0.01;
		this.candidate = null;
		this.sustained = false;
		this.lastClap = null;
		this.blockedUntil = 0;
	}

	threshold() {
		return Math.max(this.o.minPeak, this.floor * this.o.floorRatio);
	}

	feed(t, peak) {
		const o = this.o;
		if (this.candidate) {
			const c = this.candidate;
			c.peak = Math.max(c.peak, peak);
			if (peak < c.peak * o.decayRatio) {
				this.candidate = null;
				return this.onClap(c.start);
			}
			if (t - c.start > o.maxClapMs) {
				this.candidate = null;
				this.sustained = true;
			}
			return false;
		}
		if (this.sustained) {
			if (peak >= this.threshold() * 0.5) return false;
			this.sustained = false;
		}
		if (t >= this.blockedUntil && peak >= this.threshold()) {
			this.candidate = { start: t, peak };
			return false;
		}
		this.floor += (peak - this.floor) * o.floorAlpha;
		return false;
	}

	onClap(t) {
		const prev = this.lastClap;
		if (prev !== null && t - prev >= this.o.minGapMs && t - prev <= this.o.maxGapMs) {
			this.lastClap = null;
			this.blockedUntil = t + this.o.refractoryMs;
			return true;
		}
		this.lastClap = t;
		return false;
	}
}
