const POLL_MS = 2000;

async function status() {
	const res = await fetch("/api/device/status", { cache: "no-store" });
	return res.json();
}

function screen() {
	const box = document.createElement("div");
	box.className = "pairing";
	box.innerHTML = `
		<div class="pairing-card">
			<div class="pairing-logo">Z</div>
			<h1>이 기기를 등록해야 합니다</h1>
			<p class="pairing-msg"></p>
			<div class="pairing-code" hidden></div>
			<button type="button" class="send pairing-btn" hidden>등록 요청</button>
		</div>`;
	document.body.replaceChildren(box);
	return {
		msg: box.querySelector(".pairing-msg"),
		code: box.querySelector(".pairing-code"),
		button: box.querySelector(".pairing-btn"),
	};
}

async function pair(first) {
	const ui = screen();
	let countdown = null;
	const show = (s) => {
		clearInterval(countdown);
		ui.button.hidden = true;
		ui.code.hidden = true;
		if (s.state === "approved") {
			location.reload();
		} else if (s.state === "pending") {
			const deadline = Date.now() + s.msLeft;
			const tick = () => {
				const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
				ui.msg.textContent = `맥의 웹 지그미니 화면에 뜬 요청을 ${left}초 안에 승인해 주세요. 같은 번호인지 확인하세요. (${s.name})`;
			};
			tick();
			countdown = setInterval(tick, 1000);
			ui.code.textContent = s.code;
			ui.code.hidden = false;
		} else if (s.locked) {
			ui.msg.textContent = "등록 요청이 3번 실패해 잠겼습니다. 맥에서 잠금을 풀어야 다시 요청할 수 있습니다.";
		} else {
			const head = s.state === "denied" ? "등록이 거절됐거나 30초 안에 승인되지 않았습니다." : "이 폰에서 처음 접속했습니다.";
			ui.msg.textContent = `${head} 등록을 요청하면 맥에서 30초 안에 승인해야 합니다. (남은 요청 ${s.attemptsLeft}번)`;
			ui.button.hidden = false;
		}
	};
	ui.button.onclick = async () => {
		ui.button.disabled = true;
		try {
			const res = await fetch("/api/device/request", { method: "POST" });
			const body = await res.json();
			if (res.status === 429) throw new Error("다른 등록 요청이 처리 중입니다. 잠시 후 다시 시도하세요.");
			if (!res.ok && res.status !== 423) throw new Error(body.error ?? String(res.status));
			show(body);
		} catch (err) {
			ui.msg.textContent = `요청하지 못했습니다: ${err instanceof Error ? err.message : err}`;
		} finally {
			ui.button.disabled = false;
		}
	};
	show(first);
	setInterval(() => status().then(show).catch(() => {}), POLL_MS);
}

const first = await status().catch(() => ({ state: "none" }));
if (first.state === "trusted" || first.state === "approved") await import("./app.js");
else await pair(first);
