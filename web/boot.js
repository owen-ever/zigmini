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
	let timer = null;
	const show = (s) => {
		ui.button.hidden = true;
		ui.code.hidden = true;
		if (s.state === "pending") {
			ui.msg.textContent = `맥의 웹 지그미니 화면에 뜬 요청을 승인해 주세요. 같은 번호인지 확인하세요. (${s.name})`;
			ui.code.textContent = s.code;
			ui.code.hidden = false;
			if (!timer) timer = setInterval(() => status().then(show).catch(() => {}), POLL_MS);
		} else if (s.state === "approved") {
			clearInterval(timer);
			location.reload();
		} else {
			clearInterval(timer);
			timer = null;
			ui.msg.textContent = s.state === "denied" ? "등록이 거절됐습니다. 다시 요청할 수 있습니다." : "이 폰에서 처음 접속했습니다. 등록을 요청하면 맥에서 승인할 수 있습니다.";
			ui.button.hidden = false;
		}
	};
	ui.button.onclick = async () => {
		ui.button.disabled = true;
		try {
			const res = await fetch("/api/device/request", { method: "POST" });
			const body = await res.json();
			if (!res.ok) throw new Error(body.error ?? String(res.status));
			show(body);
		} catch (err) {
			ui.msg.textContent = `요청하지 못했습니다: ${err instanceof Error ? err.message : err}`;
		} finally {
			ui.button.disabled = false;
		}
	};
	show(first);
}

const first = await status().catch(() => ({ state: "none" }));
if (first.state === "trusted" || first.state === "approved") await import("./app.js");
else await pair(first);
