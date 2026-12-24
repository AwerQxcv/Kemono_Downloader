# 비효율 구조 개선 계획

코드 분석(2026-12-23)에서 찾은 비효율 구조를 처리할 순서대로 정리했습니다.
줄 번호는 분석한 커밋 `d475fa2` 기준입니다. 그 뒤 작가 페이지 선택 기능이 추가되면서 `Kemono_Downloader.js`는 156행 이후로 약 100줄 밀렸으니, 함수 이름으로 찾아 주세요.

## 처리 순서 요약

| 순서 | 항목 | 영향 | 관련 파일 | 상태 |
|---|---|---|---|---|
| 1 | history 모드에서 파일마다 다운로드 기록 전체 검색 | 높음 | `event_page.js` | ✅ 완료 |
| 2 | `f:` 파일 기록이 끝없이 쌓이고, 전체 저장소를 한 번에 로드 | 높음 | `event_page.js`, `popup.js`, `settings.js` | ✅ 완료 (정리 정책은 필요 없음으로 결정) |
| 3 | 진행 상태를 폴링으로 확인 (루프 여러 개가 같은 정보 조회) | 높음 | `Kemono_Downloader.js`, `event_page.js` | ✅ 완료 |
| 4 | MutationObserver가 확장 자신이 만든 토스트에도 반응 | 높음 | `Kemono_Downloader.js` | ✅ 완료 |
| 5 | Blob URL, `batchMap`, 진행 폴링 누수 | 중간 | `event_page.js`, `Kemono_Downloader.js` | ✅ 완료 |
| 6 | 파일마다 순차 지연 (속도 조절이 세 겹) | 높음 | `Kemono_Downloader.js` | ✅ 완료 |
| 7 | 작가 일괄 다운로드의 완전 직렬 처리, 전역 `postData` | 중간 | `Kemono_Downloader.js` | ✅ 완료 |
| 8 | API 요청 낭비 (Accept 재시도, 실패 결과 캐시, 순차 await) | 중간 | `Kemono_Downloader.js` | ✅ 완료 |
| 9 | 상수, 기본값, i18n 함수 중복 | 중간 | 여러 파일 | ✅ 완료 |
| 10 | 백그라운드의 추가 `downloads.search` 호출 | 중간 | `event_page.js` | ✅ 완료 |
| 11 | 업데이트 노트와 로케일 비대화 | 중간 | `update-notes.html`, `_locales/*` | 🟡 일부 (쓰지 않는 키 삭제. 노트 내용은 그대로) |
| 12 | 작은 비효율과 저장소 정리 | 낮음 | 여러 파일 | ✅ 완료 (icon.png는 그대로) |

## 진행 기록 (2026-12-23)

- 1번: `getHistoryIndex()`가 다운로드 기록을 한 번만 검색해 `HISTORY_CACHE_TTL`(60초) 동안 공유합니다. (그 뒤 history 방식 자체를 삭제해 이 코드는 없어졌습니다. 아래 "파일 기록 형식 변경" 참고)
- 2번: 팝업은 체크박스 키만 읽습니다. `f:` 기록을 항상 남기는 것은 의도된 설계여서(나중에 record 모드로 바꿔도 동작하도록) 그대로 두었습니다. 기록 정리(기간·개수 상한)는 필요 없다고 결정했습니다(2026-12-23). 기록이 많아져도 용량이 수 GB 수준까지 커지지 않기 때문입니다.
- 3번: 작가 일괄 다운로드의 상태 확인을 타이머 하나(`run.pollTimer`)로 합쳤습니다. `batch-status`는 개수만 돌려주고, 파일 목록은 `detail: true`로 요청할 때만 보냅니다. push 방식 전환은 하지 않았습니다.
- 3번(push): 백그라운드가 항목 상태가 바뀔 때 `batch-progress`를 배치마다 500ms 스로틀(trailing)로 탭에 보냅니다. 콘텐츠 스크립트는 이를 바로 알림에 반영하고, `batch-status` 폴링은 5초 간격의 안전장치로 남겼습니다(놓친 푸시, 쉬는 시간 카운트다운, 잃어버린 배치 감지; `LOST_BATCH_POLLS` 3).
- 4번: MutationObserver가 확장 자신의 UI 변경은 무시합니다. `storage.onChanged`는 화면에서 읽은 게시글만 반영하고, 다시 그리기를 디바운스합니다.
- 5번: Blob URL을 해제하고, 탭을 닫거나(`tabs.onRemoved`) 5분 동안 활동이 없으면(`BATCH_DISPATCH_TIMEOUT`) 배치를 정리합니다. 백그라운드가 잃어버린 배치는 `unknownIds`로 알려 주며, 5번 연속 나오면 정리합니다.
- 6번: 파일 사이 간격(`numDownloadDelay`, 기본 150ms)을 백그라운드 `pumpQueue`가 맞추도록 옮겼습니다. 콘텐츠 스크립트는 파일마다, 게시글마다 기다리지 않습니다(`CREATOR_POST_INTERVAL` 삭제).
- 7번: `globalThis`를 쓰지 않고, 설정은 `buildSettings()`로 만든 객체를, 게시글은 `ctx = { settings, post }`로 명시적으로 넘깁니다. 작가 일괄 다운로드는 다음 게시글 정보를 하나 미리 받아 둡니다. 작가 일괄 다운로드 중에도 게시글 하나 다운로드를 할 수 있습니다.
- 추가 기능: `cbSkipPreviewOnly` 설정(기본 꺼짐)을 켜면, 원본을 받을 수 없는 파일을 썸네일로 받지 않고 건너뜁니다.
- 8번: 게시글 정보와 작가 이름을 동시에 요청합니다. 작가 이름은 요청 결과(Promise)를 함께 쓰고, 성공한 결과만 캐시합니다. 처음 성공한 Accept 헤더를 기억하고, 게시글 단위 매크로 값은 캐시합니다. 토스트 CSS는 상수로 두고 버전 속성으로 비교합니다. 저장소 읽기를 줄였습니다.
- 9번: 공용 값과 함수를 `shared.js`로 모았습니다(기록 접두사, 기본값 `DEFAULT_SETTINGS`, parse 함수, `localizeHtmlPage`). 배포 파일 목록은 `package-files.txt` 하나를 `deploy.sh`와 `deploy.bat`이 함께 읽습니다.
- 10번: 다운로드 시작 때 하던 추가 `downloads.search` 호출을 없애고, 먼저 도착한 이벤트를 잠시 보관했다가 처리합니다(`earlyDeltas`). 멈춤 감지는 여러 항목을 동시에 확인하고, 배치 취소는 대기열을 한 번만 걸러냅니다.
- 11번: 쓰지 않는 키 `update_notes_new`, `update_notes_imp`를 삭제했습니다. 업데이트 노트 내용과 `release.md`는 그대로 두었습니다.
- 파일 기록 형식 변경 / history 방식 삭제 / 기록 이전: 새 파일 기록은 저장 경로 대신 `f:<service>/<user>/<post>/<id>` = 1 로 씁니다. id는 서버 파일 해시 앞 12자리(해시가 없으면 `n-` + 이름 해시, 본문은 `text`, `shared.js`의 `fileRecordId`)이고, 콘텐츠 스크립트가 `download`/`blob` 메시지의 `recordKey`로 보냅니다. 예전 경로 키는 `legacyDownloadedFiles`로 읽기만 하며 건너뛰기는 새 키 또는 예전 키로 확인합니다. `history` 건너뛰기 방식과 그 색인(1번의 `getHistoryIndex` 등)은 삭제했고, 저장된 `history`는 `record`로 바꿉니다. 받은 파일을 다운로드 목록에서 지우는 `cbEraseDownloadList` 설정(기본 꺼짐)을 추가했습니다. 설정 페이지의 "기록 이전" 버튼은 사이트 탭에서 `p:` 기록이 있는 게시글을 다시 불러와 지금 설정으로 경로를 만들고, 예전 키나 브라우저 다운로드 목록과 일치하는 파일을 새 키로 옮깁니다(끝까지 마치면 일치한 예전 키 삭제, 커서로 이어서 하기).
- 12번: `DEBUG_LOG`를 껐습니다. CI가 `main` 브랜치와 `upload-artifact@v4`를 쓰도록 고쳤습니다. `release/*.zip`은 git 추적에서 뺐습니다(파일은 남아 있음). 쓰지 않는 `clear_settings()`를 삭제했습니다. 같은 계산의 반복은 8번에서 정리했습니다.

6번은 효과가 크지만 백그라운드 대기열 구조를 함께 바꿔야 해서 3번 뒤에 둡니다.
5번은 수정 범위가 작아서 앞당겼습니다.

---

## 1. history 모드에서 파일마다 다운로드 기록 전체 검색

- 위치: `event_page.js:340` `existsInBrowserHistory`, `:388` `downloadAndTrack`
- 문제:
  - `downloads.search({ query: [baseName] })`는 `001.jpg` 같은 파일 이름만으로 부분 일치 검색을 합니다. 다른 작가나 다른 게시글의 같은 이름 파일까지 모두 결과로 돌아옵니다.
  - 이 검색이 파일마다 제한 없이 동시에 실행됩니다.
- 영향: 브라우저 다운로드 기록이 수천 건을 넘으면 대기열에 들어가는 시점부터 느려집니다. `pendingChecks`가 늘어나 작가 일괄 다운로드가 "대기열 가득"으로 잘못 판단합니다.
- 방향:
  - 전체 저장 경로로 검색해 결과 수를 줄입니다.
  - 또는 배치를 시작할 때 완료된 다운로드를 한 번 검색해 Set으로 캐시하고, `downloads.onCreated`/`onErased`로 갱신합니다.
  - 확인 단계에 동시 실행 상한을 둡니다.

## 2. `f:` 파일 기록 누적과 `storage.local.get(null)`

- 위치: `event_page.js:73`, `:319` `markDownloaded`, `:560` `finishItem`, `popup.js:26`, `settings.js:600`, `:611`
- 문제:
  - skip 모드가 `off`여도 완료된 파일은 모두 `f:` 키로 기록됩니다. 기간 제한이나 개수 상한이 없습니다.
  - 백그라운드는 시작할 때 저장소 전체를 읽어 메모리 Set에 계속 들고 있습니다.
  - 팝업은 체크박스 4개를 읽으려고 저장소 전체를 불러옵니다.
- 영향: 기록이 쌓일수록 확장 시작 시간, 팝업 여는 시간, 메모리와 저장소 사용량이 늘어납니다.
- 방향:
  - 필요한 키만 지정해 조회합니다(팝업은 4개 키).
  - `record` 모드일 때만 기록하거나, 게시글 단위로 필요한 키만 지연 로드합니다.
  - `time` 기준으로 오래된 기록을 정리합니다.
  - 로드가 끝나기 전에 도착한 메시지가 기본값 `skipMode='off'`로 처리되는 경쟁 조건도 함께 정리합니다.

## 3. 폴링으로 진행 상태 확인

- 위치:
  - 게시글 진행: `Kemono_Downloader.js:1268` `startPostProgress`, 1초마다 `batch-status` 요청
  - 작가 일괄 다운로드: `statusTimer`(2초), `waitForQueueRoom`(1초), `waitLogTimer`(5초), `cancelTimer`(1초), 모두 `downloadCreator` 근처
  - 응답 생성: `event_page.js:227-250`
- 문제:
  - `statusTimer`와 `waitForQueueRoom`이 같은 `queue-status`를 동시에 조회합니다.
  - 취소한 뒤에도 일부 타이머가 계속 요청을 보내고, 받은 응답을 버립니다.
  - `batch-status` 응답에 남은 파일 목록 전체가 들어갑니다. 화면에는 개수만 쓰이고, 목록은 디버그 로그에만 쓰입니다.
- 방향:
  - 백그라운드가 상태가 바뀔 때 `tabs.sendMessage`로 진행 수치를 알려 주도록 바꿉니다(스로틀링 포함).
  - 배치마다 `done/total` 카운터를 증분으로 유지합니다.
  - 그 전 단계로 폴러를 하나로 합치고, 개수만 응답하게 하고, 취소하면 바로 `clearInterval` 합니다.

## 4. MutationObserver 범위

- 위치: `Kemono_Downloader.js:1549`, `:1445` `renderDownloadStatus`, `:1533` `storage.onChanged`
- 문제:
  - `document.body` 전체를 `subtree`까지 감시합니다. 확장이 만든 토스트의 텍스트가 1초마다 바뀌어도 반응하고, 그때마다 모든 `article.post-card`를 다시 훑습니다.
  - 배지를 바꾸면 그 변경이 다시 Observer를 부릅니다.
  - `storage.onChanged`는 디바운스 없이 바로 다시 그립니다.
- 방향:
  - `#kd-toast-container` 안에서 일어난 변경은 무시합니다.
  - 감시 대상을 카드 목록 컨테이너로 좁힙니다.
  - `scheduleRenderDownloadStatus`로 다시 그리기를 묶습니다.
  - 카드에서 키를 구하는 결과는 WeakMap에 캐시합니다.

## 5. 누수 경로

- 텍스트 Blob URL을 해제하지 않습니다. `event_page.js:203`에 `revokeObjectURL`이 없고, `Kemono_Downloader.js:445`에서는 주석 처리되어 있습니다. 항목이 완료, 실패, 취소로 확정될 때 해제합니다.
- 다운로드 중 탭을 닫으면 `batch-end`가 오지 않아 `batchMap` 항목이 영구히 남습니다. `tabs.onRemoved`에서 정리하거나, 일정 시간 활동이 없으면 정리합니다.
- 백그라운드가 재시작되면 게시글 진행 토스트의 1초 폴링이 끝나지 않습니다. 백그라운드가 모르는 batchId라고 응답하면 폴링을 멈추고, 시간 제한도 둡니다.
- `downloadedPosts`, `requestedPostKeys`, `postProgressToasts`가 비워지지 않습니다.

## 6. 파일마다 순차 지연

- 위치: `Kemono_Downloader.js:458` `dlContent`, `numDownloadDelay`(기본 150ms)
- 문제: 백그라운드에 이미 동시 실행 수 제한과 대기열이 있고, 작가 모드에는 `waitForQueueRoom`도 있습니다. 같은 제한이 세 겹으로 걸려 있습니다.
- 영향: 파일이 300개인 게시글은 요청을 넘기는 데만 약 45초가 걸립니다.
- 방향: 게시글 하나의 파일 목록을 메시지 한 번으로 보내고, 속도 조절은 백그라운드 대기열에 맡깁니다.

## 7. 작가 일괄 다운로드의 직렬 처리

- 위치: `Kemono_Downloader.js` `downloadCreator`, `globalThis.postData`
- 문제:
  - 모든 `getX()`와 매크로가 전역 `postData`에 묶여 있습니다. 그래서 다음 게시글을 미리 받아 둘 수 없고, 일괄 다운로드 중에는 단일 다운로드도 막힙니다.
  - `downloadCreator` 하나가 약 185줄로, UI, 폴링, 재시도, 저장소 접근을 모두 담고 있습니다.
- 방향: `postData`를 인자로 넘기는 구조로 바꿉니다. 그다음 N번째 게시글을 전송하는 동안 N+1번째 게시글 정보를 받는 파이프라인을 만듭니다.

## 8. API 요청 낭비

- `fetchPostData`(`:113`)는 게시글 API와 프로필 API를 순서대로 기다립니다. `Promise.all`로 병렬 호출할 수 있습니다.
- `apiGet`(`:83`)은 어떤 Accept 헤더가 통했는지 기억하지 않습니다. 처음 성공한 값을 모듈 변수에 저장합니다.
- `userNameCache`(`:137`)는 실패한 결과도 영구히 캐시하고, 취소 signal을 전달하지 않습니다.
- 다운로드 한 번에 `storage.local.get`이 세 번 따로 일어납니다. 한 번으로 합칩니다.

## 9. 중복 정의

- 기본값, 설정 키, `p:`/`f:` 접두사, `MAX_CONCURRENT_LIMIT`, 완료 집계 규칙이 `event_page.js`, `Kemono_Downloader.js`, `settings.js`, `settings.html`에 따로 정의되어 있습니다.
- `localizeHtmlPage()`가 `settings.js`, `popup.js`, `update-notes.js`에 복사되어 있습니다.
- 방향: 공용 `shared.js`와 `i18n.js`로 모읍니다. manifest의 `background.scripts`와 각 HTML에서 함께 로드합니다.

## 10. 백그라운드의 추가 검색 호출

- `event_page.js:544`: 다운로드를 시작할 때마다 `downloads.search({id})`를 한 번 더 호출합니다. 매핑에 없는 `onChanged` 이벤트를 잠시 버퍼링했다가 다시 처리하면 이 호출이 필요 없습니다.
- `event_page.js:683`: 멈춤 감지가 항목마다 `search`를 순서대로 `await`합니다. 한 번에 모아 조회하거나 병렬로 처리합니다.

## 11. 업데이트 노트와 로케일

- 모든 버전의 업데이트 노트가 `update-notes.html`과 4개 `messages.json`에 하드코딩되어 쌓입니다. `update_notes_*` 키는 61개로, 전체 키의 약 32%입니다.
- 방향: 최근 N개 버전만 남기거나 구조화된 데이터로 분리합니다.
- 사용하지 않는 키 `update_notes_new`, `update_notes_imp`를 삭제합니다.
- `release.md`는 v1.2.3 이후 갱신되지 않았습니다. 정리하거나 삭제합니다.

## 12. 작은 비효율과 저장소 정리

- 파일마다 같은 값을 다시 계산합니다.
  - `decodeHtmlEntities`는 호출할 때마다 `DOMParser`로 문서 하나를 통째로 파싱합니다. `&`가 없으면 그대로 반환하게 합니다.
  - `sanitizeText`는 매번 정규식을 새로 만듭니다.
  - `convertMacrosInPath`는 게시글 단위 매크로를 파일마다 다시 치환합니다.
- 토스트를 띄울 때마다 약 180줄짜리 CSS `<style>`을 새로 만들고 비교합니다.
- `DEBUG_LOG = true`가 배포본에서도 켜져 있습니다(두 스크립트 모두). 로그 인자는 플래그와 상관없이 먼저 계산되므로, 비싼 로그는 `if (DEBUG_LOG)`로 감쌉니다.
- `settings.js`는 16개 필드를 수동으로 나열합니다. `clear_settings()`는 어디서도 호출되지 않습니다.
- 저장소 정리:
  - 참조되지 않는 `icon.png`(약 202KB)
  - `.gitignore`에 `release/`가 있는데도 커밋된 `release/*.zip` 3개
  - `deploy.sh`와 `deploy.bat`에 이중으로 관리되는 배포 파일 목록
- CI: `.github/workflows/deploy.yml`은 `master` push에만 실행되는데, 기본 브랜치는 `main`입니다. 지원이 끝난 `upload-artifact@v3`를 쓰고, 매번 `apt install 7zip`을 실행합니다.

---

# 추후 할 일 (기능)

## 작가 목록 화면에 다운로드 상태 표시 (구현함)
- **구현함:** 작가 카드 오른쪽 위에 모든 게시글을 받았으면 ✓, 일부만 받았으면 "M/N"(완전히 받은 게시글 수 / 전체 게시글 수)을 표시합니다.
  - **바뀜:** 개수 표시(M/N, 총 게시물 수)는 없앴습니다. 지금은 상태 아이콘(✓ / ⚠ / ✕)과 새 게시글 아이콘(●)만 표시합니다. 아래 "진행 기록" 참고.
  - 새 저장 항목(`c:` 등)은 만들지 않았습니다. 백그라운드가 `p:` 기록으로 작가별 개수(`creatorStats`)를 메모리에 만들고, `creator-status` 메시지로 알려 줍니다.
  - 전체 게시글 수는 프로필 API의 `post_count`를 씁니다. 기록이 있는 작가만, 동시에 2개까지 요청합니다.
  - **작가 카드를 찾는 선택자(`CREATOR_CARD_SELECTORS`)는 실제 사이트 DOM을 보지 못하고 추측한 것입니다.** 실제 사이트(작가 목록, 검색 결과, 즐겨찾기)에서 확인한 뒤 조정이 필요할 수 있습니다.
- 처음 계획 (참고용):
- 작가 페이지가 아니라 **작가들의 목록**을 보는 화면에서, 다운로드한 적이 있는 작가를 표시합니다.
  - 체크 표시를 붙입니다.
  - "게시글 N개 중 M개 다운로드"처럼 진행 정도를 보여 줍니다.
- 참고:
  - 게시글 기록은 `p:<service/user/post>` 키로 저장되어 있습니다. 작가별로 모으려면 `p:<service/user/` 접두사로 묶어야 합니다.
  - `storage.local`에는 접두사로 조회하는 기능이 없습니다. 그래서 작가별 요약 기록(예: `c:<service/user>` = { done, time })을 따로 두는 방식을 검토해야 합니다.
  - 작가의 전체 게시글 수는 작가 카드나 프로필 API에서 얻을 수 있는지 확인이 필요합니다.
  - 배지 표시 코드(`renderDownloadStatus`, `applyStatusBadge`)를 확장해서 씁니다.

## 진행 기록

- 설정 페이지에 "다운로드 기록" 탭을 추가했습니다(작가별 표, 게시물 펼치기, 검색 / 정렬, 행 삭제, "정보 새로 고침"). 이를 위해 `p:` 기록에 `title`을, 작가 정보 `c:<service/user>` = { name, postCount, countTime }를 새로 저장합니다(백그라운드만 씀, `creator-meta` 메시지).
- 작가 표시를 바꿨습니다: 받은 / 총 게시물 수 표시와 총 개수를 알아내는 코드(프로필 `post_count`, 목록 끝 offset 요청, 페이지 이분 탐색)를 없애고, 작가 목록 배지와 다운로드 기록 탭 모두 상태 아이콘(✓ / ⚠ / ✕)과 "마지막 다운로드 뒤의 새 글" 아이콘(●, 첫 목록 페이지 50개 기준, "50+")만 보여 줍니다. 작가별 제외 단어(`c:`의 `excludeKeywords`)를 두어 작가 일괄 다운로드의 기본값과 새 글 세기에 함께 씁니다. 확인 결과는 `c:`의 `newCheck` = { time, count, words }에 저장하고, 그 작가를 다시 받으면 지웁니다. 남은 일: 작가별 제외 단어는 기록 내보내기 / 가져오기에 들어가지 않습니다.
