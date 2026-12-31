package dev.zigmini.core.strings

val GatewayFailureStrings: Map<String, Pair<String, String>> = mapOf(
    "gateway.failure.title" to ("Cannot connect to this gateway" to "이 게이트웨이에 연결할 수 없어요"),
    "gateway.failure.Offline" to ("This device isn’t connected to a network." to "기기가 네트워크에 연결되어 있지 않아요."),
    "gateway.failure.Address" to ("The gateway address couldn’t be found." to "게이트웨이 주소를 찾을 수 없어요."),
    "gateway.failure.Route" to ("This network can’t reach the gateway." to "이 네트워크에서 게이트웨이에 연결할 수 없어요."),
    "gateway.failure.Refused" to ("The gateway refused the connection. Check that it’s running." to "게이트웨이가 연결을 받지 않아요. 실행 중인지 확인해 주세요."),
    "gateway.failure.Timeout" to ("The gateway didn’t answer in time." to "게이트웨이가 제때 응답하지 않았어요."),
    "gateway.failure.Secure" to ("A secure connection couldn’t be made. Check the server certificate." to "보안 연결을 만들 수 없어요. 서버 인증서를 확인해 주세요."),
    "gateway.failure.OtherComputer" to (
        "This isn’t the computer this phone was enrolled with. If zigmini was installed anew there, enroll this phone again." to
            "이 폰을 등록한 컴퓨터가 아니에요. 그 컴퓨터에 zigmini를 새로 설치했다면 이 폰을 다시 등록해 주세요."
        ),
    "gateway.failure.Rejected" to ("The gateway didn’t accept this device’s credentials." to "게이트웨이가 이 기기의 인증을 거절했어요."),
    "gateway.failure.InvalidReply" to ("The gateway returned an unreadable response." to "게이트웨이 응답을 읽을 수 없어요."),
    "gateway.failure.Handshake" to ("The chat connection couldn’t start." to "채팅 연결을 시작하지 못했어요."),
    "gateway.failure.Disconnected" to ("The connection to the gateway was lost." to "게이트웨이와 연결이 끊겼어요."),
    "gateway.failure.Http" to ("The server returned an error (HTTP {status})." to "서버가 오류를 반환했어요(HTTP {status})."),
    "gateway.failure.enrollAgain" to ("Enroll this device again" to "이 기기 다시 등록하기"),
    "gateway.failure.enrollHint" to (
        "If the computer is on and this keeps happening, enroll this device again. Your current enrollment stays until the new one is complete." to
            "컴퓨터가 켜져 있는데도 계속 연결되지 않으면 이 기기를 다시 등록하세요. 새 등록이 끝날 때까지 지금 등록은 그대로 남아요."
        ),
)
