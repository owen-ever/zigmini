// The words web/commands.js understands. Unlike display strings, these are matched in BOTH languages whatever the UI
// language is (a user may type either), so commands.js reads both sides of this dictionary. A value is a comma list.
export default {
	en: {
		"commands.tts.names": "/tts,tts",
		"commands.wake.names": "/wake,wake",
		"commands.clap.names": "/clap,clap",
		"commands.on": "on",
		"commands.off": "off",
		"commands.status": "/options",
		"commands.readFull": "/read",
		"commands.closeEars": "/closeears",
		"commands.devices": "/devices",
		"commands.devices.prefix": "/devices",
		"commands.devices.delete": "delete,remove",
		"commands.mode": "mode",
		"commands.particle": "=",
	},
	ko: {
		"commands.tts.names": "음성답변,음성응답",
		"commands.wake.names": "호출어대기,호출어,웨이크워드",
		"commands.clap.names": "박수감지,박수",
		"commands.on": "켜,켜줘,켜기,켜라,켜주세요,활성화,활성화해,활성화해줘,활성화해주세요,활성화시켜,활성화시켜줘",
		"commands.off": "꺼,꺼줘,끄기,꺼라,꺼주세요,비활성화,비활성화해,비활성화해줘,비활성화해주세요,비활성화시켜,비활성화시켜줘",
		"commands.status": "/옵션,옵션,옵션상태",
		"commands.readFull": "전체읽어줘,전체읽어,전체다읽어줘,전부읽어줘,다읽어줘,전체읽어주세요,전체듣기",
		"commands.closeEars": "귀닫아,귀닫아줘,귀좀닫아,귀좀닫아줘,귀닫아라",
		"commands.devices": "/기기,기기목록",
		"commands.devices.prefix": "/기기",
		"commands.devices.delete": "삭제,지워,지워줘",
		"commands.mode": "모드",
		"commands.particle": "을,를",
	},
};
