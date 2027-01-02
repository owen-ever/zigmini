package dev.zigmini.core.strings

/** Gateway update button lines (core/GatewayUpdate.kt): key to (English, Korean). */
val GatewayUpdateStrings: Map<String, Pair<String, String>> = mapOf(
    "update.consentOnMac" to ("Agree to the new notice in the web settings on the computer, then update." to "컴퓨터의 웹 설정에서 새 안내문에 동의한 뒤 업데이트하세요."),
    "update.startFailed" to ("Could not start the update (HTTP {status})" to "업데이트를 시작하지 못했습니다 (HTTP {status})"),
    "update.pendingQuestions" to ("{count} question(s) are waiting for your answer. Answer them in the inbox first, then update." to "답을 기다리는 질문이 {count}개 있습니다. 확인함에서 먼저 답해 주세요. 답한 뒤 업데이트할 수 있습니다."),
    "update.confirm" to ("Update the gateway from {current} to {latest}. The gateway restarts briefly during the update." to "게이트웨이를 {current} 에서 {latest} 버전으로 업데이트합니다. 업데이트하는 동안 게이트웨이가 잠시 다시 시작됩니다."),
)
