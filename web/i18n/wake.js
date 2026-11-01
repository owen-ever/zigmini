// The wake word and cancel words web/wake.js listens for. Both sides are matched whatever the UI language is (speech
// can be either), so wake.js reads both sides of this dictionary. A value is a comma list.
export default {
	en: {
		"wake.hey": "hey,hi",
		"wake.hey.triple": "hey",
		"wake.name": "zig,jig",
		"wake.cancel": "cancel,stop",
	},
	ko: {
		"wake.hey": "헤이,해이,헤의,해의,에이",
		"wake.hey.triple": "헤이,해이,헤의,해의,에이",
		"wake.name": "지그,지급,지구,지기,찌그,치그,지크,직",
		"wake.cancel": "취소,그만,아니야,아니,멈춰",
	},
};
