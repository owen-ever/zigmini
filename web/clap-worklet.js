class ClapPeakProcessor extends AudioWorkletProcessor {
	constructor() {
		super();
		this.peak = 0;
		this.samples = 0;
		this.frameSamples = Math.round(sampleRate / 100);
	}

	process(inputs) {
		const channel = inputs[0]?.[0];
		if (channel) {
			for (let i = 0; i < channel.length; i++) {
				const v = Math.abs(channel[i]);
				if (v > this.peak) this.peak = v;
			}
			this.samples += channel.length;
			if (this.samples >= this.frameSamples) {
				this.port.postMessage({ t: currentTime * 1000, peak: this.peak });
				this.peak = 0;
				this.samples = 0;
			}
		}
		return true;
	}
}

registerProcessor("clap-peak", ClapPeakProcessor);
