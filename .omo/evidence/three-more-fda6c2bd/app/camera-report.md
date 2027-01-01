# 1064 카메라를 거부했을 때의 안내를 알기 쉽게 하기 (개선)

기준 커밋은 `beb9e9923`입니다. 시험은 `run-app.sh`로 돌렸습니다(결과: `app-runs.txt`). 경로를 줄여 씁니다. `app/`은 `android/app/src/main/kotlin/dev/zigmini/app/`입니다.

## 왜 고장 글이 나왔나 (확인됨)

QR을 읽는 부품은 zxing-android-embedded 4.3.0입니다. 이 부품의 `CaptureManager`는 카메라 권한을 스스로 묻습니다.

1. 거부하면 `onRequestPermissionsResult`가 `displayFrameworkBugMessageAndExit`를 부릅니다. 이때 넘기는 글은 앱이 따로 정하지 않으면 비어 있습니다.
2. 이 함수는 글이 비어 있으면 카메라 고장의 글을 씁니다.
3. 카메라가 정말 고장 났을 때(`cameraError`)도 같은 글을 씁니다. 그래서 둘을 구분할 수 없었습니다.

`CameraCaptureTest`가 부품의 화면을 열고 권한을 거부해 그 글을 직접 읽었습니다(`camera-words.txt`).

## 바꾼 방법

글만 바꾸는 방법도 있습니다. 부품이 받는 값 `MISSING_CAMERA_PERMISSION_DIALOG_MESSAGE`에 우리 글을 넣으면 됩니다. 이 방법은 쓰지 않았습니다. 그 창에는 "확인" 버튼 하나뿐이라, 누르면 바로 가는 버튼을 둘 수 없기 때문입니다.

대신 앱이 권한을 먼저 묻고, 허용된 뒤에만 부품의 화면을 엽니다. 그래서 부품은 거부를 만나지 않습니다. 부품의 고장 글은 카메라가 정말 고장일 때만 나옵니다.

| 파일 | 내용 |
| --- | --- |
| `app/CameraHelp.kt` | 무엇이 막고 있는지 정하는 규칙 `cameraHelpOf`. 카메라가 있는지, 허용됐는지, 폰이 다시 묻는지를 봅니다. |
| `app/MainActivity.kt` | 권한을 묻고, 답에 따라 QR 화면을 열거나 안내를 보입니다. |
| `app/ui/Pairing.kt` | 안내 상자. 직접 등록하는 방법의 글이 있던 자리에 나옵니다. |
| core `strings/ScreensStrings.kt` | 안내의 글(`screens.pair.camera.*`) |

## 경우마다 나오는 것

| 경우 | 까닭과 할 일 | 버튼 |
| --- | --- | --- |
| 한 번 거부함 | 아직 허용되지 않았습니다. 폰이 물으면 허용하세요. | **카메라 허용하기**: 폰이 다시 묻습니다 |
| 폰이 더 묻지 않음 | 폰의 설정에서 허용합니다. 권한, 카메라를 차례로 누릅니다. | **폰의 설정 열기** |
| 설정에서 켜고 돌아옴 | 안내가 사라집니다. | 안내의 버튼으로 갔으면 QR 화면이 바로 열립니다 |
| 카메라가 없음 | 카메라를 찾지 못했습니다. 권한은 묻지 않습니다. | 없음 |
| 카메라가 고장 남 | 부품의 고장 글이 나옵니다. 권한 글은 나오지 않습니다. | 부품의 "확인" |

- 앞의 세 가지와 카메라가 없는 폰에는 등록 글을 붙여 넣는 방법이 함께 나옵니다. **카메라 없이 등록하기**를 누르면 그 칸으로 갑니다.
- 글은 화면의 언어로 나옵니다. 등록하기 전에는 폰의 언어입니다(개선 1036의 규칙).
- 직접 등록하는 방법의 글과 등록 글이 틀렸을 때의 글에 있던 "맥의 설정"을 "컴퓨터의 설정"으로 바꿨습니다. 윈도우를 쓰는 사람도 읽고, 셋업 작업의 안내서도 "컴퓨터"라고 씁니다. QR 화면의 글("맥의 기기 등록 QR을 비추세요")은 이 안내에 들지 않아 그대로 두었습니다.

## 시험

새 시험은 10개이고, 그중 3개(30%)가 뮤테이션 감시입니다.

- `CameraHelpTest` 7개: 진짜 `MainActivity`에서 버튼을 누르고 폰의 답을 흉내 냅니다. 옛 코드에서도 컴파일되게 썼습니다.
- `CameraHelpGuardTest` 3개, 뮤테이션은 `CameraHelpMutationTest`
- 기존 시험 `UprightTest`와 `FirstLanguageTest`는 QR 화면을 열기 전에 카메라를 허용하게 했습니다. 확인하는 것은 그대로입니다.

## 그림

`~/Documents/zigmini-output/three-more-fda6c2bd/app-runs/`에 있습니다.

- 고치기 전: `before/camera/scanner-ko.png`, `scanner-en.png` (부품의 고장 창)
- 고친 뒤: `after/camera/ko-*.png`, `en-*.png` (한 번 거부함, 설정, 카메라 없음, 어두운 화면, 폭 320, 글자 1.5배)

## 확인하지 못한 것

- 진짜 폰과 가상 폰. 폰이 묻는 창, 제조사마다 다른 설정 화면의 이름을 보지 못했습니다. 안내의 "권한", "카메라"는 Android의 이름입니다.
- 정말 고장 난 카메라. 부품의 소스와, 카메라가 허용되면 부품의 화면이 열린다는 시험으로만 확인했습니다.
- 회사가 카메라를 막은 폰과, 빠른 설정에서 카메라를 끈 폰. 이때 나오는 글은 부품과 Android가 정합니다.

## 합친 뒤 고칠 줄 (셋업 작업의 파일)

`feat/easy-setup-47ca2c5d`의 끝 커밋 `98aed7b09`과, 그것을 합친 `integration/next-da756f76`(`8c2be601b`)을 읽었습니다. 고치지 않았습니다. 줄 번호와 "지금"의 글은 통합 브랜치의 것입니다. 카메라를 말하는 셋업 화면의 글은 폰의 기본 카메라로 찍는 첫째 QR에 관한 것이라 그대로 맞습니다.

| 파일:줄 | 지금 | 바꿀 글 |
| --- | --- | --- |
| `docs/images/phone-app-first.en.svg:15` | Can't scan the code? On the Mac, press Create | Can't scan the code? On the computer, press Create |
| `docs/images/phone-app-first.ko.svg:15` | QR을 찍을 수 없으면 맥의 설정 > | QR을 찍을 수 없으면 컴퓨터의 설정 > |
| `docs/phone-app.ko.md:119` 아래에 한 문단 | 없음 | 카메라를 허용하지 않았으면 앱에 **카메라를 쓸 수 없습니다**가 나옵니다. **카메라 허용하기**나 **폰의 설정 열기**를 눌러 허용하면 됩니다. 카메라 없이 등록하려면 아래를 따르세요. |
| `docs/phone-app.md:119` 아래에 한 문단 | 없음 | If you didn't allow the camera, the app says **The camera can't be used**. Press **Allow the camera** or **Open the phone's settings** to allow it. To enroll without the camera, follow these steps. |

`docs/phone-app.ko.md:103`과 `docs/phone-app.md:103`의 "폰이 카메라를 써도 되는지 물으면 허용하고"는 그대로 맞습니다.
