package dev.zigmini.core.strings

/**
 * The gateways of the work page (app/ui/StatusGateways.kt), in their one row and in the lists of them, and what their computers use
 * (core/Resources.kt): key to (English, Korean). A `.said` text is what a screen reader says for a value and its bar.
 */
val StatusGatewaysStrings: Map<String, Pair<String, String>> = mapOf(
    "gateway.switch" to ("Tap to switch" to "눌러서 전환"),
    "gateway.open" to ("Connected" to "연결됨"),
    "gateway.connecting" to ("Connecting…" to "연결하는 중…"),
    "gateway.closed" to ("Disconnected" to "연결 끊김"),
    "gateway.activeOpen" to ("In use · connected" to "사용 중 · 연결됨"),
    "gateway.activeConnecting" to ("In use · connecting…" to "사용 중 · 연결하는 중…"),
    "gateway.activeClosed" to ("In use · disconnected" to "사용 중 · 연결 끊김"),
    "resource.cpu" to ("CPU" to "CPU"),
    "resource.ram" to ("RAM" to "RAM"),
    "resource.disk" to ("Disk" to "디스크"),
    "resource.engine" to ("Engine" to "엔진"),
    "resource.cpu.said" to ("{percent}% of the CPU used" to "CPU {percent}% 사용"),
    "resource.ram.said" to ("{used} of {total} RAM used" to "RAM {total} 가운데 {used} 사용"),
    "resource.disk.said" to ("{used} of {total} disk space used" to "디스크 {total} 가운데 {used} 사용"),
    "resource.engine.said" to ("The engine uses {used} of {total} RAM" to "엔진이 RAM {total} 가운데 {used} 사용"),
    "resource.unknown.said" to ("{name}: no value" to "{name} 값 없음"),
    "resource.reading" to ("Reading what the computer uses" to "컴퓨터가 쓰는 자원을 읽는 중"),
    "resource.old" to ("Update it to see these" to "업데이트하면 보입니다"),
    "resource.lost" to ("Can't connect" to "연결할 수 없음"),
)
