// The 작업 상태 hub as a WebGL particle formation (three.js, vendored): Zig's profile icon is sampled into points that
// gather into the character at the hub, two orbit rings and a faint dust field around it. The SVG drawing above the canvas
// keeps every card, link, signal and control; this layer only replaces the hub's look and reacts to its signals.
//
// Power: the render loop runs only while the region is shown, the page is visible, the canvas is on screen and something
// moves (main is working, a burst is fading or the first formation is gathering). Otherwise it draws one still frame and
// stops. prefers-reduced-motion draws still frames only. Without WebGL the caller keeps the SVG hub.

const ICON_URL = "zigmini-profile.svg";
/** A custom icon's points come from the opaque pixels inside this circle, as the round avatar shows it. */
const CUSTOM_RADIUS = 0.48;
const THREE_URL = "./vendor/three.points.min.js";
const ICON_SAMPLE = 200;
const MAX_POINTS = 3200;
const RING_POINTS = 640;
const DUST_POINTS = 170;
/** The figure's size as a multiple of the hub radius. */
const FIGURE = 2.5;
const FORM_S = 1.8;
const STEADY_FPS = 30;
const BURST_COLORS = { "ws-receive": [1, 0.81, 0.36], "ws-hear": [0.89, 0.91, 1], "ws-pulse": [0.64, 0.67, 1] };
const BURST_GAIN = { "ws-receive": 1, "ws-hear": 0.85, "ws-pulse": 0.55 };

const HUB_VERTEX = `
uniform float uTime, uLive, uBurst, uForm, uUnit, uSize;
uniform vec2 uCenter;
uniform vec3 uBurstColor;
attribute vec2 aHome;
attribute vec4 aSeed;
attribute float aLum;
varying vec3 vColor;
varying float vAlpha;
void main() {
	vec2 home = uCenter + vec2(aHome.x, -aHome.y) * uSize;
	float ang = aSeed.x * 6.2831853;
	vec2 scatter = uCenter + vec2(cos(ang), sin(ang)) * uSize * (0.8 + aSeed.y * 1.3);
	float f = smoothstep(aSeed.z * 0.45, aSeed.z * 0.45 + 0.55, uForm);
	vec2 p = mix(scatter, home, f);
	p += vec2(sin(uTime * 1.9 + aSeed.w * 40.0), cos(uTime * 1.6 + aSeed.x * 40.0)) * 0.55 * uLive;
	vec2 d = p - uCenter;
	float r = length(d);
	float sw = uLive * 0.05 * sin(uTime * 0.9 - r * 0.09);
	p = uCenter + mat2(cos(sw), sin(sw), -sin(sw), cos(sw)) * d;
	vec2 dir = r > 0.001 ? d / r : vec2(0.0, 1.0);
	p += dir * uBurst * (2.0 + aSeed.y * 11.0);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
	gl_PointSize = (1.4 + aLum * 0.6 + uBurst * 0.9) * uUnit;
	vec3 dark = vec3(0.47, 0.52, 1.0);
	vec3 light = vec3(0.93, 0.95, 1.0);
	vColor = mix(mix(dark, light, aLum), uBurstColor, uBurst * 0.75);
	float twinkle = 1.0 - 0.25 * uLive * (0.5 + 0.5 * sin(uTime * 3.1 + aSeed.w * 60.0));
	vAlpha = (0.78 + 0.22 * aLum) * (0.3 + 0.7 * f) * twinkle;
}`;

const RING_VERTEX = `
uniform float uSpin, uLive, uBurst, uUnit, uSize, uForm;
uniform vec2 uCenter;
uniform vec3 uBurstColor;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
	float ring = step(0.55, aSeed.x);
	float a = aSeed.y * 6.2831853 + uSpin * mix(1.0, -0.62, ring);
	vec2 e = mix(vec2(0.47, 0.47), vec2(0.6, 0.2), ring) * uSize * (1.0 + (aSeed.z - 0.5) * 0.05 + uBurst * 0.06);
	vec2 q = vec2(cos(a) * e.x, sin(a) * e.y);
	float tilt = ring * -0.42;
	q = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * q;
	gl_Position = projectionMatrix * modelViewMatrix * vec4(uCenter + q, 0.0, 1.0);
	// Two bright arcs per ring travel with the points, so the turning reads at a glance; at rest they stand still.
	float lead = pow(0.5 + 0.5 * sin(aSeed.y * 6.2831853 * 2.0), 4.0);
	gl_PointSize = (1.0 + aSeed.w * 0.9 + lead * 1.4 * uLive) * uUnit;
	vColor = mix(mix(vec3(0.5, 0.55, 0.95), vec3(0.85, 0.9, 1.0), lead * uLive), uBurstColor, uBurst * 0.6);
	vAlpha = (0.16 + 0.1 * lead + uLive * (0.25 + 0.6 * lead) + 0.3 * uBurst) * uForm;
}`;

const DUST_VERTEX = `
uniform float uDrift, uUnit, uLive;
uniform vec2 uView;
attribute vec4 aSeed;
varying vec3 vColor;
varying float vAlpha;
void main() {
	vec2 p = aSeed.xy * uView + vec2(cos(aSeed.z * 6.2831853), sin(aSeed.z * 6.2831853)) * uDrift * (2.0 + aSeed.w * 6.0);
	p = mod(p, uView);
	gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, -p.y, 0.0, 1.0);
	gl_PointSize = (0.7 + aSeed.w * 1.0) * uUnit;
	vColor = vec3(0.6, 0.64, 0.95);
	vAlpha = 0.12 + 0.22 * aSeed.w + 0.08 * uLive;
}`;

const FRAGMENT = `
varying vec3 vColor;
varying float vAlpha;
void main() {
	float d = length(gl_PointCoord - 0.5);
	if (d > 0.5) discard;
	gl_FragColor = vec4(vColor, smoothstep(0.5, 0.08, d) * vAlpha);
}`;

function seeded(count) {
	const seeds = new Float32Array(count * 4);
	for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
	return seeds;
}

/**
 * Points of the icon's opaque pixels, centred and scaled to a unit square, with each point's luminance. A custom icon
 * (any [url] but the default) is clipped to a circle first, so an opaque photo forms a round figure like its avatar.
 */
async function sampleIcon(url = ICON_URL) {
	const img = new Image();
	img.src = url;
	await img.decode();
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = ICON_SAMPLE;
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (url !== ICON_URL) {
		ctx.beginPath();
		ctx.arc(ICON_SAMPLE / 2, ICON_SAMPLE / 2, ICON_SAMPLE * CUSTOM_RADIUS, 0, Math.PI * 2);
		ctx.clip();
	}
	ctx.drawImage(img, 0, 0, ICON_SAMPLE, ICON_SAMPLE);
	const { data } = ctx.getImageData(0, 0, ICON_SAMPLE, ICON_SAMPLE);
	const points = [];
	for (let y = 0; y < ICON_SAMPLE; y += 2) {
		for (let x = 0; x < ICON_SAMPLE; x += 2) {
			const i = (y * ICON_SAMPLE + x) * 4;
			if (data[i + 3] < 140) continue;
			const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
			points.push([x + Math.random() * 1.6, y + Math.random() * 1.6, lum]);
		}
	}
	for (let i = points.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[points[i], points[j]] = [points[j], points[i]];
	}
	const kept = points.slice(0, MAX_POINTS);
	const xs = kept.map((p) => p[0]);
	const ys = kept.map((p) => p[1]);
	const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
	const span = Math.max(maxX - minX, maxY - minY) || 1;
	const home = new Float32Array(kept.length * 2);
	const lum = new Float32Array(kept.length);
	kept.forEach(([x, y, l], i) => {
		home[i * 2] = (x - (minX + maxX) / 2) / span;
		home[i * 2 + 1] = (y - (minY + maxY) / 2) / span;
		lum[i] = l;
	});
	return { home, lum, count: kept.length };
}

function webglAvailable() {
	try {
		const probe = document.createElement("canvas");
		return Boolean(probe.getContext("webgl2") ?? probe.getContext("webgl"));
	} catch {
		return false;
	}
}

/**
 * Starts the particle hub inside [graph] (the region's `.ws-graph`). Resolves to the effects handle, or null when WebGL,
 * the library or the icon is unavailable (the SVG hub then stays). [onLost] runs if the GPU context is lost later.
 */
export async function createHubEffects(graph, { reducedMotion, onLost, iconUrl = ICON_URL } = {}) {
	if (!webglAvailable()) return null;
	let THREE;
	let icon;
	let shownUrl = iconUrl;
	const custom = iconUrl === ICON_URL ? null : sampleIcon(iconUrl).catch((error) => {
		console.warn("work status particles: custom icon unavailable, using the default:", error);
		shownUrl = ICON_URL;
		return sampleIcon();
	});
	try {
		[THREE, icon] = await Promise.all([import(THREE_URL), custom ?? sampleIcon()]);
	} catch (error) {
		console.warn("work status particles unavailable:", error);
		return null;
	}
	const canvas = document.createElement("canvas");
	canvas.className = "ws-gl-canvas";
	canvas.setAttribute("aria-hidden", "true");
	let renderer;
	try {
		renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: "low-power", premultipliedAlpha: false });
	} catch (error) {
		console.warn("work status particles unavailable:", error);
		return null;
	}
	renderer.setClearColor(0x000000, 0);
	const scene = new THREE.Scene();
	const camera = new THREE.OrthographicCamera(0, 1, 0, -1, -10, 10);
	const uniforms = {
		uTime: { value: 0 }, uLive: { value: 0 }, uBurst: { value: 0 }, uForm: { value: 0 }, uUnit: { value: 1 }, uSize: { value: 100 },
		uSpin: { value: 0 }, uDrift: { value: 0 }, uCenter: { value: [0, 0] }, uView: { value: [1, 1] }, uBurstColor: { value: new THREE.Color(1, 1, 1) },
	};
	const material = (vertexShader) => new THREE.ShaderMaterial({
		uniforms, vertexShader, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
	});
	const cloud = (count, attrs, vertexShader) => {
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(count * 3), 3));
		for (const [name, array, size] of attrs) geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
		const points = new THREE.Points(geometry, material(vertexShader));
		points.frustumCulled = false;
		scene.add(points);
		return points;
	};
	cloud(DUST_POINTS, [["aSeed", seeded(DUST_POINTS), 4]], DUST_VERTEX);
	cloud(RING_POINTS, [["aSeed", seeded(RING_POINTS), 4]], RING_VERTEX);
	let figure = cloud(icon.count, [["aHome", icon.home, 2], ["aLum", icon.lum, 1], ["aSeed", seeded(icon.count), 4]], HUB_VERTEX);
	let iconRequest = 0;

	const reduced = () => Boolean(reducedMotion?.matches);
	const state = { live: false, active: true, pageVisible: !document.hidden, inView: true, layout: null, frame: 0, last: 0, steadyAt: 0, destroyed: false };
	// The gathering plays only for a viewer: a page opened in the background starts formed.
	if (reduced() || document.hidden) uniforms.uForm.value = 1;
	graph.prepend(canvas);
	graph.classList.add("ws-gl");

	function fit() {
		const svg = graph.querySelector(":scope > svg.ws-svg");
		if (!svg || !state.layout) return;
		const box = svg.getBoundingClientRect();
		const area = graph.getBoundingClientRect();
		if (box.width === 0 || box.height === 0) return;
		canvas.style.left = `${box.left - area.left}px`;
		canvas.style.top = `${box.top - area.top}px`;
		canvas.style.width = `${box.width}px`;
		canvas.style.height = `${box.height}px`;
		const ratio = Math.min(window.devicePixelRatio || 1, 2);
		renderer.setPixelRatio(ratio);
		renderer.setSize(box.width, box.height, false);
		uniforms.uUnit.value = (box.width / state.layout.width) * ratio;
	}

	function draw() {
		renderer.render(scene, camera);
	}

	function moving() {
		if (reduced()) return false;
		return state.live || uniforms.uLive.value > 0.002 || uniforms.uBurst.value > 0.002 || uniforms.uForm.value < 1;
	}

	function shouldRun() {
		return !state.destroyed && state.active && state.pageVisible && state.inView && state.layout !== null;
	}

	function tick(now) {
		state.frame = 0;
		if (!shouldRun()) return;
		const dt = Math.min(0.05, state.last ? (now - state.last) / 1000 : 0);
		const steady = state.live && uniforms.uBurst.value <= 0.002 && uniforms.uForm.value >= 1;
		if (steady && state.last && now - state.last < 1000 / STEADY_FPS - 1) {
			state.frame = requestAnimationFrame(tick);
			return;
		}
		state.last = now;
		uniforms.uTime.value += dt;
		uniforms.uForm.value = Math.min(1, uniforms.uForm.value + dt / FORM_S);
		const target = state.live ? 1 : 0;
		uniforms.uLive.value += (target - uniforms.uLive.value) * Math.min(1, dt * 4);
		if (Math.abs(target - uniforms.uLive.value) < 0.01) uniforms.uLive.value = target;
		uniforms.uSpin.value += dt * 1.9 * uniforms.uLive.value;
		uniforms.uDrift.value += dt * 0.35 * uniforms.uLive.value;
		uniforms.uBurst.value = Math.max(0, uniforms.uBurst.value - dt * 1.6);
		draw();
		if (moving()) state.frame = requestAnimationFrame(tick);
		else state.last = 0;
	}

	/** Draws the current frame and keeps the loop running only while something moves and the hub can be seen. */
	function wake() {
		if (!shouldRun()) {
			if (state.frame) cancelAnimationFrame(state.frame);
			state.frame = 0;
			state.last = 0;
			return;
		}
		if (reduced()) {
			uniforms.uForm.value = 1;
			uniforms.uBurst.value = 0;
			uniforms.uLive.value = state.live ? 1 : 0;
			draw();
			return;
		}
		if (!state.frame) {
			draw();
			if (moving()) state.frame = requestAnimationFrame(tick);
		}
	}

	const resize = new ResizeObserver(() => { fit(); wake(); draw(); });
	resize.observe(graph);
	const seen = new IntersectionObserver((entries) => {
		state.inView = entries.some((entry) => entry.isIntersecting);
		wake();
	});
	seen.observe(graph);
	const onVisibility = () => { state.pageVisible = !document.hidden; wake(); };
	document.addEventListener("visibilitychange", onVisibility);
	const onMotion = () => wake();
	reducedMotion?.addEventListener?.("change", onMotion);

	function destroy() {
		if (state.destroyed) return;
		state.destroyed = true;
		if (state.frame) cancelAnimationFrame(state.frame);
		resize.disconnect();
		seen.disconnect();
		document.removeEventListener("visibilitychange", onVisibility);
		reducedMotion?.removeEventListener?.("change", onMotion);
		scene.traverse((node) => { node.geometry?.dispose(); node.material?.dispose(); });
		renderer.dispose();
		canvas.remove();
		graph.classList.remove("ws-gl");
	}

	canvas.addEventListener("webglcontextlost", (event) => {
		event.preventDefault();
		destroy();
		onLost?.();
	});

	return {
		/** The drawing's size and hub (SVG units) and whether main is working; called on every render. */
		update({ width, height, hub, live }) {
			const changed = !state.layout || state.layout.width !== width || state.layout.height !== height || state.layout.hub.x !== hub.x || state.layout.hub.y !== hub.y || state.layout.hub.r !== hub.r;
			state.layout = { width, height, hub };
			state.live = live;
			if (changed) {
				camera.left = 0;
				camera.right = width;
				camera.top = 0;
				camera.bottom = -height;
				camera.updateProjectionMatrix();
				uniforms.uCenter.value = [hub.x, -hub.y];
				uniforms.uSize.value = hub.r * FIGURE;
				uniforms.uView.value = [width, height];
				fit();
			}
			wake();
		},
		/** A signal reached Zig: the formation flares out and gathers again, tinted like the signal. */
		pulse(kind) {
			if (reduced() || state.destroyed) return;
			const color = BURST_COLORS[kind] ?? BURST_COLORS["ws-pulse"];
			uniforms.uBurstColor.value.setRGB(color[0], color[1], color[2]);
			uniforms.uBurst.value = Math.max(uniforms.uBurst.value, BURST_GAIN[kind] ?? 0.5);
			wake();
		},
		/**
		 * Re-forms the figure from the icon at [url] (improvement 60); the points gather again as on the first load. A url
		 * that fails to load keeps the current figure. A newer call wins over a slower earlier one.
		 */
		async setIcon(url) {
			if (state.destroyed || url === shownUrl) return;
			const request = ++iconRequest;
			let next;
			try {
				next = await sampleIcon(url);
			} catch (error) {
				console.warn("work status particles: icon unavailable, keeping the current one:", error);
				return;
			}
			if (state.destroyed || request !== iconRequest) return;
			shownUrl = url;
			const material = figure.material;
			scene.remove(figure);
			figure.geometry.dispose();
			material.dispose();
			figure = cloud(next.count, [["aHome", next.home, 2], ["aLum", next.lum, 1], ["aSeed", seeded(next.count), 4]], HUB_VERTEX);
			if (!reduced() && !document.hidden) uniforms.uForm.value = 0;
			wake();
			if (!state.frame) draw();
		},
		/** False while the region is folded to its head: the loop stops until it is shown again. */
		setActive(active) {
			state.active = active;
			wake();
		},
		destroy,
	};
}
