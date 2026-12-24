// === 공용 값 ===
// 콘텐츠 스크립트(Kemono_Downloader.js), 백그라운드(event_page.js), 설정·팝업·업데이트 안내 페이지가 함께 쓰는 값과 함수.
// 모듈이 아닌 일반 스크립트라 manifest.json과 각 html에서 이 파일을 먼저 불러오고, 같은 전역 범위를 나눠 씀.
// 그래서 여기 있는 이름은 다른 스크립트에서 다시 선언하면 안 됨 (같은 이름의 const를 다시 선언하면 불러올 때 SyntaxError)

// 받은 파일 / 게시글 기록의 storage 키 앞부분 (event_page.js 참고)
//   "f:<service>/<user>/<post>/<파일 id>" = 1   (파일 id는 아래 fileRecordId 참고)
//   "f:<저장 경로(소문자, / 구분)>" = 1 또는 "service/user/post"   예전 형식. 새로 쓰지 않고 읽기만 함 (건너뛰기 확인, 기록 이전)
//   "p:<service/user/post>" = { status: 'complete' | 'partial' | 'failed', time, title? }
//   "c:<service/user>" = { name?, excludeKeywords?, newCheck?: { time, count, words } }   작가 정보 (백그라운드만 씀. event_page.js의 mergeCreatorMeta)
//     excludeKeywords: 작가별 제외 단어 (없음 = 공용 txtExcludeKeywords를 씀, "" = 제외 없음)
//     newCheck: 마지막 새 게시글 확인 결과 (time = 확인을 시작한 시각, count = 새 게시글 수, words = 셀 때 쓴 제외 단어.
//       이 작가의 게시글 기록이 새로 생기면 지움. 읽는 쪽은 time >= 마지막 다운로드 시각이고 words가 지금 단어와 같을 때만 씀)
const FILE_RECORD_PREFIX = 'f:';
const POST_RECORD_PREFIX = 'p:';
const CREATOR_META_PREFIX = 'c:';
//     site: 그 작가를 받은(또는 확인에 성공한) 사이트의 origin (SITE_ORIGINS 중 하나)

// 지원하는 사이트 origin (앞쪽일수록 먼저 시도함)
const SITE_ORIGINS = Object.freeze(['https://kemono.cr', 'https://pawchive.st', 'https://pawchive.pw']);

// === 파일 기록 id ===
// 저장 경로는 설정(매크로)을 바꾸면 달라지므로, 새 형식은 게시글 키 + 서버 파일의 id로 기록함
//   - kemono 파일 주소는 /e5/01/<64자리 16진수 해시>.mp4 형식 → 해시 앞 12자리 (소문자)
//     썸네일로 받는 파일은 실제로 받는 주소(/thumbnail/data/.../<해시>.jpg)의 해시를 씀
//   - 주소에서 해시를 찾을 수 없으면(다른 서버의 임시 주소 등) "n-" + 파일 이름(소문자)의 32비트 FNV-1a 해시 8자리
//     (이름이 없으면 주소에서 ?와 # 뒤를 뗀 부분). 같은 게시글 안에서 이름이 같은 파일은 같은 id가 됨 (드문 경우라 그대로 둠)
//   - 게시글 본문 텍스트 파일 → "text"
// 콘텐츠 스크립트가 다운로드 요청(recordKey)과 기록 이전에서 만들고, 백그라운드와 설정 페이지는 형식 확인에 씀
const FILE_TEXT_RECORD_ID = 'text';
const FILE_HASH_PATTERN = /\/([0-9a-fA-F]{64})(?:\.[^/?#]*)?(?:[?#]|$)/;
// f:를 뗀 새 형식 키 "service/user/post/<id>". 이 형식이 아닌 f: 키는 모두 예전 형식(저장 경로)으로 봄
// (예전 형식은 파일 이름에 확장자가 붙으므로 마지막 부분이 이 id 형식과 겹치지 않음)
const FILE_RECORD_KEY_PATTERN = /^[^/\s]+\/[^/\s]+\/[^/\s]+\/(?:[0-9a-f]{12}|text|n-[0-9a-f]{8})$/;

// 32비트 FNV-1a 해시 (16진수 8자리). 해시가 없는 파일의 id용이라 보안 용도가 아님
function shortStringHash(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

// url: 실제로 받는 주소, name: 원본 파일 이름 (주소에 해시가 없을 때만 씀)
function fileRecordId(url, name = '') {
  const match = typeof url === 'string' ? url.match(FILE_HASH_PATTERN) : null;
  if (match) return match[1].substring(0, 12).toLowerCase();
  let fallback = typeof name === 'string' ? name.trim() : '';
  if (!fallback && typeof url === 'string') fallback = url.split(/[?#]/)[0];
  return 'n-' + shortStringHash(fallback.toLowerCase());
}

// 게시글 키("service/user/post")와 파일 id → 새 형식 파일 기록 키 (앞부분 f: 제외)
function fileRecordKey(postKey, id) {
  return `${postKey}/${id}`;
}

// f:를 뗀 파일 기록 키가 새 형식인지
function isFileRecordKey(key) {
  return typeof key === 'string' && FILE_RECORD_KEY_PATTERN.test(key);
}

// 기록 이전(예전 형식 → 새 형식)의 storage 키 (event_page.js의 "기록 이전" 참고)
//   migrationStatus = { state: 'running' | 'paused' | 'cancelled' | 'done' | 'error', processed, total, matched, converted, removedLegacy, notFound, failedPosts, time, error? }
//   migrationCursor = 마지막으로 처리한 게시글 키 (정렬 순서. 다시 시작하면 그다음부터)
const MIGRATION_STATUS_KEY = 'migrationStatus';
const MIGRATION_CURSOR_KEY = 'migrationCursor';

// 설정 기본값과 범위
const DEFAULT_MAX_RETRY = 5; // 재시도 횟수 (0 = 재시도 안 함)
// 동시에 진행할 최대 다운로드 수 (1~5. 1이면 하나가 끝나야 다음 파일 시작)
// 너무 많이 동시에 받으면 서버가 응답을 끊는 경우가 많아 최대 5개로 제한
const DEFAULT_MAX_CONCURRENT = 3;
const MAX_CONCURRENT_LIMIT = 5;
const DEFAULT_DOWNLOAD_DELAY = 150; // 다운로드 시작 사이의 최소 간격 (ms. 0이면 간격 없음). 서버 429 방지용
// 같은 이름의 파일이 있을 때 동작 ("uniquify": 001(1).jpg 처럼 새 이름, "overwrite": 덮어쓰기)
const CONFLICT_ACTIONS = ['uniquify', 'overwrite'];
const DEFAULT_CONFLICT_ACTION = 'uniquify';
// 이미 받은 파일 건너뛰기 방식 (event_page.js 참고)
// 예전의 'history'(브라우저 다운로드 기록) 방식은 없어짐. 저장된 'history'는 parseSkipMode가 'record'로 읽음
const SKIP_MODES = ['off', 'record'];
const DEFAULT_SKIP_MODE = 'off';
const DEFAULT_THUMBNAIL_TEXT = '_Thumbnail'; // $Thumbnail$ 매크로에 들어갈 문구
const DEFAULT_NOTIFICATION_FORMAT = '$PlatformName$ $UserName$ - $Title$'; // 다운로드 결과 알림 문구

// 설정 페이지의 기본값 (키는 설정 요소의 id = storage 키). "기본값으로" 버튼과 첫 실행 때 이 값으로 저장함.
// 새 설정을 추가할 때는 여기에 기본값을 넣고, settings.html의 요소 / settings.js의 저장·불러오기 / 쓰는 쪽(콘텐츠 스크립트나 백그라운드)에 키를 추가
const DEFAULT_SETTINGS = Object.freeze({
  cbDlText: true,
  cbDlImages: true,
  cbDlAttachments: true,
  cbRemoveDupByUrl: true,
  cbSkipKemonoOrigin: true, // 설정 전(undefined)에도 켜진 것으로 봄
  cbSkipPreviewOnly: false, // 설정 전(undefined)에도 꺼진 것으로 봄
  cbEraseDownloadList: false, // 받기에 성공한 파일을 브라우저 다운로드 목록에서 지움 (디스크의 파일은 그대로)
  txtBasePath: 'Kemono_Downloader/$PlatformName$/$UserName$/$YY$$MM$$DD$_$Title$',
  txtTextPath: '__main__text__',
  txtImagesPath: '$ImageCounter#3$',
  txtAttachmentsPath: '$AttName$',
  txtThumbnailText: DEFAULT_THUMBNAIL_TEXT,
  numRetryCount: DEFAULT_MAX_RETRY,
  numDownloadDelay: DEFAULT_DOWNLOAD_DELAY,
  numMaxConcurrent: DEFAULT_MAX_CONCURRENT,
  selConflictAction: DEFAULT_CONFLICT_ACTION,
  selSkipDownloaded: DEFAULT_SKIP_MODE,
  txtNotificationFormat: DEFAULT_NOTIFICATION_FORMAT,
});

// 숫자 설정 읽기 (백그라운드와 설정 페이지가 같은 규칙으로 읽고 저장하도록)
// 0은 "재시도 안 함"을 뜻하는 유효한 값이므로 || 대신 NaN/음수일 때만 기본값 사용
function parseRetryCount(value) {
  const n = parseInt(value);
  return isNaN(n) || n < 0 ? DEFAULT_MAX_RETRY : n;
}

// 최대 동시 다운로드 수는 1~5. 예전 설정의 0(제한 없음)이나 5보다 큰 값은 5로
function parseMaxConcurrent(value) {
  const n = parseInt(value);
  if (isNaN(n) || n < 0) return DEFAULT_MAX_CONCURRENT;
  return n === 0 ? MAX_CONCURRENT_LIMIT : Math.min(n, MAX_CONCURRENT_LIMIT);
}

// 0은 "간격 없음"을 뜻하는 유효한 값
function parseDownloadDelay(value) {
  const n = parseInt(value);
  return isNaN(n) || n < 0 ? DEFAULT_DOWNLOAD_DELAY : n;
}

// 건너뛰기 방식 (백그라운드와 콘텐츠 스크립트가 같은 규칙으로 읽도록). 없어진 'history' 방식은 'record'로 읽음
function parseSkipMode(value) {
  if (value === 'history') return 'record';
  return SKIP_MODES.includes(value) ? value : DEFAULT_SKIP_MODE;
}

// === 제외 단어 (작가 일괄 다운로드와 새 게시글 확인이 같은 규칙을 씀) ===
// "WIP, 진행중" → ['wip', '진행중']
function parseExcludeKeywords(text) {
  return String(text || '').split(',').map((keyword) => keyword.trim().toLowerCase()).filter((keyword) => keyword);
}

// 제목에 키워드가 하나라도 들어 있으면 제외 (대소문자 구분 없음)
function isExcludedTitle(title, keywords) {
  const lower = String(title || '').toLowerCase();
  return keywords.some((keyword) => lower.includes(keyword));
}

// 작가에게 실제로 적용할 제외 단어 문자열: 작가별 단어가 있으면(빈 문자열 포함) 그것, 없으면 공용 단어
function effectiveExcludeKeywords(own, global) {
  return typeof own === 'string' ? own : (typeof global === 'string' ? global : '');
}

// === 새 게시글 확인 ===
// 작가 목록 첫 페이지(최신순 50개)에서 "마지막 다운로드 뒤에 올라온, 기록이 없고 제외 단어에 걸리지 않는" 게시글 수를 셈
// 첫 페이지가 모두 해당하면 그보다 많을 수 있으므로 "50+"로 표시
const NEW_POST_PAGE_SIZE = 50;
const NEW_POST_CHECK_TTL = 6 * 60 * 60 * 1000; // 이보다 오래된 확인 결과는 작가 목록 화면에서 다시 확인

// 게시글 published("2024-01-02T03:04:05" 처럼 시간대가 없는 ISO 문자열) → ms. 시간대가 없으면 UTC로 봄. 읽을 수 없으면 NaN
function parsePublishedTime(value) {
  if (typeof value !== 'string' || !value.trim()) return NaN;
  let text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return Date.parse(text); // ISO가 아닌 형식 ("Tue, 02 Jan 2024 03:04:05 GMT" 등)
  text = text.replace(' ', 'T');
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) text += 'T00:00:00';
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text)) text += 'Z';
  return Date.parse(text);
}

// posts: 목록 API의 게시글 배열 ({ id, title, published }), recordedIds: 기록(p:)이 있는 게시글 id Set (문자열),
// lastTime: 작가의 마지막 다운로드 시각(ms), keywords: parseExcludeKeywords 결과
// 게시 시각을 읽을 수 없는 게시글은 새 글로 세지 않음
function countNewPosts(posts, recordedIds, lastTime, keywords) {
  let count = 0;
  for (const post of Array.isArray(posts) ? posts : []) {
    if (!post || post.id === undefined || post.id === null) continue;
    if (recordedIds.has(String(post.id))) continue;
    const published = parsePublishedTime(post.published || post.added);
    if (!(published > lastTime)) continue;
    if (isExcludedTitle(post.title, keywords)) continue;
    count++;
  }
  return count;
}

// 새 게시글 수 표시 ("50+" 포함)
function formatNewPostCount(count) {
  return count >= NEW_POST_PAGE_SIZE ? `${NEW_POST_PAGE_SIZE}+` : String(count);
}

// 작가 한 명의 게시글 기록 상태 (작가 목록 배지와 다운로드 기록 탭이 같은 기준을 씀)
//   실패한 게시글이 하나라도 있으면 'failed', 일부 실패만 있으면 'partial', 모두 완료면 'complete', 기록이 없으면 null
function creatorOverallStatus(stats) {
  if (!stats) return null;
  if (stats.failed > 0) return 'failed';
  if (stats.partial > 0) return 'partial';
  return stats.complete > 0 ? 'complete' : null;
}

// data-l10n-id 속성을 가진 요소의 글자를 브라우저 언어에 맞는 messages.json 문구로 바꿈 (설정·팝업·업데이트 안내 페이지)
// chrome.i18n은 Firefox에서도 쓸 수 있음
function localizeHtmlPage() {
  document.querySelectorAll('[data-l10n-id]').forEach((elem) => {
    const messageKey = elem.getAttribute('data-l10n-id');
    if (!messageKey) return;
    const message = chrome.i18n.getMessage(messageKey);
    if (message) elem.textContent = message;
  });
}
