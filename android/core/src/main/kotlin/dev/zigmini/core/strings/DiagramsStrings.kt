package dev.zigmini.core.strings

/**
 * Diagram description, controls, selection announcement and the notice of a refused diagram (app/ui/Diagrams.kt): key to
 * (English, Korean). The selection and notice texts are the shared wording of the web (web/i18n/diagram.js).
 */
val DiagramsStrings: Map<String, Pair<String, String>> = mapOf(
    "diagram.desc" to ("Diagram. {edges}" to "다이어그램. {edges}"),
    "diagram.scroll" to ("Horizontal scroll {value} / {max}" to "가로 이동 {value} / {max}"),
    "diagram.prev" to ("Previous" to "이전"),
    "diagram.next" to ("Next" to "다음"),
    "diagram.source.hide" to ("Hide source" to "소스 접기"),
    "diagram.source.show" to ("Show source" to "소스 보기"),
    "diagram.selected" to ("Selected: {item}." to "선택함: {item}."),
    "diagram.goesTo" to ("Goes to: {items}." to "나가는 흐름: {items}."),
    "diagram.comesFrom" to ("Comes from: {items}." to "들어오는 흐름: {items}."),
    "diagram.ends" to ("Ends: {items}." to "양 끝: {items}."),
    "diagram.cleared" to ("Selection cleared." to "선택을 풀었습니다."),
    "diagram.mark.changed" to ("(changed)" to "(바뀜)"),
    "diagram.mark.both" to ("(both ways)" to "(양방향)"),
    "diagram.mark.back" to ("(goes back)" to "(되돌아감)"),
    "diagram.mark.group" to ("group {label}" to "묶음 {label}"),
    "diagram.list.group" to ("Group {label}: {items}" to "묶음 {label}: {items}"),
    "diagram.list.changed" to ("Changed: {items}" to "바뀐 노드: {items}"),
    "diagram.state.linked" to ("Linked" to "이어짐"),
    "diagram.state.unlinked" to ("Not linked" to "이어지지 않음"),
    "diagram.invalid.title" to ("Can't draw this diagram" to "그릴 수 없는 도식입니다"),
    "diagram.invalid.size" to ("The diagram source is longer than 16,384 characters." to "도식 원문이 16,384자를 넘습니다."),
    "diagram.invalid.json" to ("The source is not a JSON object." to "원문이 JSON 객체가 아닙니다."),
    "diagram.invalid.version" to ("version must be 1 or 2." to "version은 1 또는 2여야 합니다."),
    "diagram.invalid.missing" to ("{path} is missing." to "{path} 칸이 없습니다."),
    "diagram.invalid.key" to ("{path} is not part of this format." to "{path} 칸은 이 형식에 없습니다."),
    "diagram.invalid.type" to ("{path} has the wrong kind of value." to "{path} 칸의 값 종류가 틀립니다."),
    "diagram.invalid.text" to ("{path} must be 1 to {max} characters of plain text." to "{path}는 1~{max}자의 글이어야 합니다(제어 문자 불가)."),
    "diagram.invalid.count" to ("{path} must have {min} to {max} items." to "{path} 개수는 {min}~{max}개여야 합니다."),
    "diagram.invalid.id" to (
        "{path} must be a unique id: a letter, then up to 31 letters, digits, _ or -." to
            "{path}는 겹치지 않는 id여야 합니다(영문자로 시작, 영문자·숫자·_·- 최대 32자)."
        ),
    "diagram.invalid.ref" to ("{path} names something that does not exist." to "{path}가 가리키는 대상이 없습니다."),
    "diagram.invalid.self" to ("{path} connects a node to itself." to "{path}는 노드를 자기 자신에 잇습니다."),
    "diagram.invalid.duplicate" to ("{path} repeats another edge." to "{path}는 다른 선과 겹칩니다."),
    "diagram.invalid.cycle" to ("Version 1 cannot draw a loop. Use version 2." to "version 1은 되돌아가는 흐름을 그릴 수 없습니다. version 2를 쓰세요."),
)
