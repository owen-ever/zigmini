package dev.zigmini.core.strings

/** Chat image placeholders and save toast (app/ui/Images.kt): key to (English, Korean). */
val ImagesStrings: Map<String, Pair<String, String>> = mapOf(
    "images.saved" to ("Saved to Photos (Pictures/zigmini)" to "사진에 저장했습니다 (Pictures/zigmini)"),
    "images.saveFailed" to ("Could not save" to "저장하지 못했습니다"),
    "images.loading" to ("Loading image…" to "이미지 불러오는 중…"),
    "images.alt" to ("Image" to "이미지"),
    "images.failed" to ("🖼 {alt}: could not load ({url})" to "🖼 {alt}: 불러오지 못했습니다 ({url})"),
)
