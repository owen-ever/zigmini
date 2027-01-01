package dev.zigmini.core.strings

/** Notices and failed-action names of the app model (app AppModel.kt): key to (English, Korean). */
val AppStrings: Map<String, Pair<String, String>> = mapOf(
    "app.deviceName" to ("Zigmini app · {model}" to "지그미니 앱 · {model}"),
    "app.badAddress" to ("The server address is not valid." to "서버 주소가 올바르지 않습니다."),
    "app.failed" to ("{action} failed · " to "{action} 실패 · "),
    "app.unreachable" to ("Cannot connect to the gateway ({detail})" to "게이트웨이에 연결할 수 없습니다 ({detail})"),
    "app.badToken" to (
        "The enrollment text is not valid. On the computer, press Create under Settings > Phone and access > Device enrollment and copy the text again." to
            "등록 글이 올바르지 않습니다. 컴퓨터의 설정 > 폰과 외부 접속 > 기기 등록에서 생성을 누르고 등록 글을 다시 복사하세요."
        ),
    "app.externalHttp" to (
        "Addresses outside home must use https. Only private IPs, Tailscale (100.64/10, *.ts.net) and .local addresses use http." to
            "집 밖의 주소는 https만 쓸 수 있습니다. 사설 IP, Tailscale(100.64/10, *.ts.net), .local 주소만 http를 씁니다."
        ),
    "app.notEnrollQr" to ("This is not a Zigmini device enrollment QR code." to "지그미니 기기 등록 QR이 아닙니다."),
    "app.newerEnrollQr" to ("This QR code needs a newer app. Update the app." to "이 QR 코드는 더 새로운 앱이 필요합니다. 앱을 업데이트하세요."),
    "app.homeWifiQr" to (
        "This QR code uses the old, unencrypted home Wi-Fi connection, which the app no longer accepts. Update zigmini on the computer, make a new QR code and scan it." to
            "이 QR 코드는 암호화하지 않는 예전 집 Wi-Fi 연결을 씁니다. 앱은 이제 이 연결을 받지 않습니다. 컴퓨터의 zigmini를 업데이트한 뒤 QR 코드를 새로 만들어 찍으세요."
        ),
    "app.enroll.token_used" to (
        "This QR code was used already. If it was not you, deny the request on the computer." to
            "이미 사용한 QR 코드입니다. 직접 등록한 것이 아니면 컴퓨터에서 요청을 거절하세요."
        ),
    "app.enroll.token_expired" to (
        "This QR code has expired. Make a new one on the computer and scan it." to
            "QR 코드의 유효 시간이 지났습니다. 컴퓨터에서 새로 만들어 찍으세요."
        ),
    "app.enroll.invalid_token" to (
        "The computer does not know this QR code. Make a new one on the computer and scan it." to
            "컴퓨터가 모르는 QR 코드입니다. 컴퓨터에서 새로 만들어 찍으세요."
        ),
    "app.download.apk_release_missing" to (
        "The new app is not on GitHub yet. Try again later." to "새 앱이 아직 GitHub에 없습니다. 나중에 다시 시도하세요."
        ),
    "app.download.apk_release_differs" to (
        "The app on GitHub is not the same file as the one in zigmini, so it was not downloaded." to
            "GitHub의 앱이 zigmini에 든 앱과 다른 파일이라 내려받지 않았습니다."
        ),
    "app.download.apk_release_unreachable" to (
        "The computer could not reach GitHub. Check its internet connection and try again." to
            "컴퓨터가 GitHub에 연결하지 못했습니다. 컴퓨터의 인터넷 연결을 확인하고 다시 시도하세요."
        ),
    "app.gatewayMismatch" to (
        "The gateway that answered is not the gateway in the QR code. The device was not enrolled." to
            "QR의 게이트웨이와 응답한 게이트웨이가 다릅니다. 등록하지 않았습니다."
        ),
    "app.enroll.denied" to ("The enrollment was denied on the computer." to "컴퓨터에서 등록을 거절했습니다."),
    "app.enroll.request_ended" to (
        "The enrollment request has ended: 10 minutes passed or zigmini restarted. Make a new QR code on the computer and scan it." to
            "등록 요청이 끝났습니다. 10분이 지났거나 zigmini가 다시 시작됐습니다. 컴퓨터에서 QR 코드를 새로 만들어 찍으세요."
        ),
    "app.enroll.offline" to (
        "The computer cannot be reached right now. The app keeps waiting for its answer." to
            "지금은 컴퓨터에 연결할 수 없습니다. 앱이 답을 계속 기다립니다."
        ),
    "app.unenrolled" to (
        "This device is no longer enrolled. Make a new enrollment QR code on the Mac and enroll again." to
            "이 기기의 등록이 해제됐습니다. 맥에서 새 등록 QR을 만들어 다시 등록하세요."
        ),
    "app.reportSpeechFailed" to (
        "Could not load the work report for speech. Check again when the app is connected." to
            "작업 보고 음성을 불러오지 못했습니다. 연결 후 다시 확인해 주세요."
        ),
    "app.reportMissing" to (
        "The work report was not found in the chat history, so it was not read aloud." to
            "지정된 작업 보고를 대화 기록에서 찾지 못해 음성을 재생하지 않았습니다."
        ),
    "app.offlineSend" to (
        "The gateway connection is lost, so the message was not sent. Send it again when the app is connected." to
            "게이트웨이 연결이 끊겨 보내지 못했습니다. 연결된 뒤 다시 보내 주세요."
        ),
    "app.offlineClear" to (
        "The gateway connection is lost, so nothing was cleared. Clear it again when the app is connected." to
            "게이트웨이 연결이 끊겨 지우지 못했습니다. 연결된 뒤 다시 지워 주세요."
        ),
    "app.offlineSendShort" to ("The gateway connection is lost, so the message was not sent." to "게이트웨이 연결이 끊겨 보내지 못했습니다."),
    "app.originalElsewhere" to (
        "The original is in the '{conv}' conversation. The app shows only the main conversation, so open it on the web." to
            "원문은 '{conv}' 대화에 있습니다. 앱은 main 대화만 보여 주므로 웹에서 확인해 주세요."
        ),
    "app.originalMissing" to ("The original card is not in the loaded chat history." to "원문 카드가 불러온 대화 기록에 없습니다."),
    "app.bookmarkMissing" to ("The bookmarked message is not in the loaded chat history." to "북마크한 메시지가 불러온 대화 기록에 없습니다."),
    "app.referenceLimit" to ("You can send up to {max} references at a time." to "참조는 한 번에 {max}개까지 보낼 수 있습니다."),
    "app.referenceImageLimit" to (
        "The referenced images are more than {max}. Remove some references." to
            "참조 이미지가 {max}장을 넘습니다. 참조를 줄여 주세요."
        ),
    "app.photoLimit" to ("You can send up to {max} photos at a time." to "사진은 한 번에 {max}장까지 보낼 수 있습니다."),
    "app.photosUnreadable" to ("Could not read {count} photos." to "사진 {count}장을 읽지 못했습니다."),
    "app.imageLimit" to (
        "References and attachments together can carry up to {max} images. Remove some references or attachments." to
            "이미지는 참조와 첨부를 합쳐 {max}장까지 보낼 수 있습니다. 참조나 첨부를 줄여 주세요."
        ),
    "app.imageTooLarge" to (
        "One prepared image is larger than 10 MiB. Make the image file smaller or remove that attachment." to
            "전송용 이미지 한 장이 10 MiB를 넘습니다. 이미지 파일 크기를 줄이거나 해당 첨부를 제거해 주세요."
        ),
    "app.uploadRefused" to (
        "The server or a proxy refused the image upload because of its size limit (413). Make the image file smaller or remove that attachment." to
            "서버 또는 프록시가 이미지 업로드 요청을 크기 제한으로 거절했습니다 (413). 이미지 파일 크기를 줄이거나 해당 첨부를 제거해 주세요."
        ),
    "app.securityLoadFailed" to ("Could not load the security check state." to "보안 확인 상태를 불러오지 못했습니다."),
    "app.baselineLoadFailed" to (
        "Could not load the baseline terms. Check the state again." to
            "기준 용어를 불러오지 못했습니다. 상태를 다시 확인하세요."
        ),
    "app.deleteUnconfirmed" to (
        "Could not confirm the delete answer. Check the state again." to
            "삭제 응답을 확인하지 못했습니다. 상태를 다시 확인하세요."
        ),
    "app.allowedLoadFailed" to (
        "Could not load the allowed values. Check the state again." to
            "허용 값을 불러오지 못했습니다. 상태를 다시 확인하세요."
        ),
    "app.allowedDeleteUnconfirmed" to (
        "Could not confirm the delete answer. Check the allowed list again." to
            "삭제 응답을 확인하지 못했습니다. 허용 목록의 조회 결과를 확인하세요."
        ),
    "app.updateRequesting" to ("Asking for the update ({current} → {latest})" to "업데이트를 요청하는 중 ({current} → {latest})"),
    "app.slotClearFailed" to ("Could not clear the slot. Tap again in a moment." to "칸을 비우지 못했습니다. 잠시 후 다시 눌러 주세요."),
    "app.memoPhotosFull" to (
        "The memo holds up to {max} photos. Remove one photo first." to
            "쪽지 사진은 {max}장까지입니다. 먼저 한 장을 지워 주세요."
        ),
    "app.memoPhotosFirst" to (
        "The memo holds up to {max} photos. Only the first {room} are uploaded." to
            "쪽지 사진은 {max}장까지입니다. 처음 {room}장만 올립니다."
        ),
    "app.memoUploadFailed" to ("Could not upload the memo photo. {detail}" to "쪽지 사진을 올리지 못했습니다. {detail}"),
    "app.memoDeleteFailed" to ("Could not delete the memo photo. {detail}" to "쪽지 사진을 지우지 못했습니다. {detail}"),
    "app.recordFailed" to ("Could not start recording: {detail}" to "녹음을 시작하지 못했습니다: {detail}"),

    "app.action.enroll" to ("Device enrollment" to "기기 등록"),
    "app.action.enrollStatus" to ("Enrollment status check" to "등록 상태 확인"),
    "app.action.manual" to ("Loading the manual" to "매뉴얼 불러오기"),
    "app.action.notificationsRead" to ("Reading the notification setting" to "알림 설정 읽기"),
    "app.action.notificationsSave" to ("Saving the notification setting" to "알림 설정 저장"),
    "app.action.bookmark" to ("Saving the bookmark" to "북마크 저장"),
    "app.action.languageSave" to ("Saving the language setting" to "언어 설정 저장"),
    "app.action.fontSave" to ("Saving the font setting" to "폰트 설정 저장"),
    "app.font.font_not_found" to ("This font is no longer on the gateway." to "이 폰트는 이제 게이트웨이에 없습니다."),
    "app.thinkingFailed" to ("Could not change the thinking level. Please try again." to "추론 수준을 바꾸지 못했습니다. 다시 시도해 주세요."),
    "app.action.update" to ("Update request" to "업데이트 요청"),
    "app.action.appDownload" to ("App download" to "앱 내려받기"),
    "app.action.speechSummary" to ("Voice answer summary" to "음성 답변 요약"),
    "app.action.speechSynthesis" to ("Voice answer synthesis" to "음성 답변 합성"),
    "app.copied" to ("Copied" to "복사했습니다"),
    "app.copyFailed" to ("Could not copy" to "복사하지 못했습니다"),
    "app.copy" to ("Copy" to "복사"),
    "app.copyCode" to ("Copy code" to "코드 복사"),
    "app.copyQuote" to ("Copy quote" to "인용 복사"),
    "app.scanPrompt" to ("Point the camera at the device registration QR code on your Mac" to "맥의 기기 등록 QR을 비추세요"),
)
