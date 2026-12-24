// === 설정 ===
// 설정 기본값(DEFAULT_*), 기록 키 앞부분(FILE_/POST_RECORD_PREFIX), 숫자 설정 읽기(parse*)는 shared.js에 있음
// 실패한 파일은 자리를 비우고(다음 파일이 먼저 시작됨) 이만큼 기다린 뒤 대기열 맨 뒤로 다시 넣음 (마지막 값이 최대)
const RETRY_DELAYS = [3000, 5000, 10000, 15000];
// 파일 하나가 실제로 받기를 시도한 시간(대기열에서 기다린 시간 제외)이 이만큼 넘으면 더 재시도하지 않음.
// 원본 파일이 사이트에서 사라진 경우는 오래 기다려도 받을 수 없으므로, 마지막 시도(최대 약 30초)까지 더해도 파일당 약 2분 안에 끝냄
const RETRY_WINDOW = 90000;
// 시작 후 이 시간 동안 한 바이트도 못 받으면 서버가 응답하지 않는 것으로 보고 취소 후 다시 시도
const NO_RESPONSE_TIMEOUT = 30000; // 30초
// 받는 도중 받은 양이 이 시간 동안 그대로면 멈춘 다운로드로 보고 취소 후 다시 시도
const STALL_TIMEOUT = 60000; // 1분
const STALL_CHECK_INTERVAL = 5000; // 5초마다 확인
// 브라우저에 다운로드를 요청했는데 이 시간 안에 시작되지 않으면 (저장 위치가 NAS 등이라 파일 만들기가 멈춘 경우 등) 포기하고 재시도
const START_TIMEOUT = 30000;
// 취소를 요청했는데 이 시간 안에 브라우저가 취소 완료를 알려주지 않으면 취소된 것으로 보고 다음으로 넘어감
const CANCEL_CONFIRM_TIMEOUT = 10000;
// batch-start 뒤 batch-end가 오지 않은 배치(탭 새로고침 등으로 콘텐츠 스크립트가 사라진 경우)에
// 이 시간 동안 새 요청(batch-start / download / blob)이 없으면 전송이 끝난 것으로 보고 마무리 (배치가 batchMap에 영원히 남지 않도록)
const BATCH_DISPATCH_TIMEOUT = 300000; // 5분
const STATUS_LOG_INTERVAL = 15000; // 상태 로그는 15초마다만

// 콘솔 디버그 로그 (문제 확인용, about:debugging → 이 확장 → 검사). 끄려면 false
const DEBUG_LOG = false;
function debugLog(...args) {
  if (DEBUG_LOG) console.log('[KD-BG]', ...args);
}

let maxRetry = DEFAULT_MAX_RETRY;
// 같은 이름의 파일이 있을 때 동작 ("uniquify": 001(1).jpg 처럼 새 이름, "overwrite": 덮어쓰기)
let conflictAction = DEFAULT_CONFLICT_ACTION;
// 동시에 진행할 최대 다운로드 수 (1~5. 1이면 하나가 끝나야 다음 파일 시작)
// 너무 많이 동시에 받으면 서버가 응답을 끊는 경우가 많아 최대 5개로 제한
let maxConcurrent = DEFAULT_MAX_CONCURRENT;
// 다운로드 시작 사이의 최소 간격 (ms. 0이면 간격 없음). 서버 429 방지용
let downloadDelay = DEFAULT_DOWNLOAD_DELAY;
let lastStartAt = 0; // 마지막으로 다운로드를 시작한 시각
let pumpTimer = null; // 간격을 채우려고 걸어 둔 pumpQueue 타이머 (하나만 유지)
// 이미 받은 파일 건너뛰기 방식
//   "off": 건너뛰지 않음
//   "record": 확장이 직접 남긴 기록(f: 항목) 기준. 성공하면 기록하고 실패하면 지움 (기록은 방식과 상관없이 항상 남김)
//             새 형식 키(downloadedFiles) 또는 예전 형식 저장 경로 키(legacyDownloadedFiles) 중 하나라도 있으면 건너뜀
//   (방식 목록 SKIP_MODES, 기본값, parseSkipMode는 shared.js. 예전의 "history" 방식은 "record"로 바뀜)
let skipMode = DEFAULT_SKIP_MODE;
// 받기에 성공한 파일을 브라우저 다운로드 목록에서 지움 (cbEraseDownloadList. 디스크의 파일은 그대로)
let eraseDownloadList = DEFAULT_SETTINGS.cbEraseDownloadList;
// 새 형식 파일 기록 "service/user/post/<id>" (f: 제외. shared.js의 fileRecordId 참고)
const downloadedFiles = new Set();
// 예전 형식 파일 기록 (저장 경로, f: 제외). 새로 쓰지 않고 건너뛰기 확인과 기록 이전에만 씀
const legacyDownloadedFiles = new Set();
// 받은 파일 / 게시글 기록은 항목마다 따로 저장함 (기록이 수천 개여도 바뀐 것만 쓰고, 다른 탭에도 바뀐 것만 전달되도록)
//   "f:<service/user/post>/<파일 id>" = 1   (콘텐츠 스크립트가 다운로드 요청의 recordKey로 보냄)
//   "f:<저장 경로>" = 1 또는 "service/user/post"   예전 형식 (읽기만 함)
//   "p:<service/user/post>" = { status: 'complete' | 'partial' | 'failed', time, title? }  게시글별 마지막 다운로드 결과 (title: 게시글 제목, 예전 기록에는 없음)
//   "c:<service/user>" = { name?, excludeKeywords?, newCheck?: { time, count, words } }  작가 이름 / 작가별 제외 단어 / 새 게시글 확인 결과 (이 파일만 씀. 아래 creatorMeta, mergeCreatorMeta)
// 예전 버전은 downloadedFiles(배열) / downloadedPosts(객체) 한 덩어리로 저장했으므로 처음 실행할 때 옮김
// (키 앞부분 FILE_RECORD_PREFIX / POST_RECORD_PREFIX는 shared.js. 설정 페이지와 콘텐츠 스크립트도 같은 값을 씀)
const pendingRecordWrites = {};
const pendingRecordRemovals = new Set();
let saveRecordsTimer = null;
// 작가별 게시글 기록 개수 (작가 목록 화면의 표시용. creator-status 메시지로 콘텐츠 스크립트에 알려 줌)
// 새 저장 항목은 만들지 않고 p: 기록에서 메모리에만 만듦 (시작할 때 전부 읽고, markPost / storage.onChanged로 갱신)
//   "service/user" → { complete, partial, failed, lastTime, lastTimeDirty, posts: Map<postKey, { status, time }> }
//   posts는 게시글의 이전 상태를 알아야 상태가 바뀔 때 개수를 두 번 세지 않으므로 둠
//   lastTimeDirty: 가장 최근 기록이 지워져 lastTime을 다시 계산해야 함 (creator-status 응답 때 계산)
const creatorStats = new Map();
// 작가 정보 "service/user" → { name?, excludeKeywords?, newCheck? } (c: 기록의 메모리 사본. 합쳐서 쓰려면 이전 값을 알아야 함)
const creatorMeta = new Map();
// 작가 키 형식 "service/user" (작가 기록 지우기 요청 검사용)
const CREATOR_KEY_PATTERN = /^[^/\s]+\/[^/\s]+$/;

// parseRetryCount / parseMaxConcurrent / parseDownloadDelay / parseSkipMode는 다른 페이지와 함께 쓰므로 shared.js에 있음
function parseConflictAction(value) {
  return CONFLICT_ACTIONS.includes(value) ? value : DEFAULT_CONFLICT_ACTION;
}

// storage에서 재시도 횟수 / 중복 파일 처리 방식 / 최대 동시 다운로드 수 로드
chrome.storage.local.get(null, (data) => {
  if (data.numRetryCount !== undefined) {
    maxRetry = parseRetryCount(data.numRetryCount);
  }
  conflictAction = parseConflictAction(data.selConflictAction);
  maxConcurrent = parseMaxConcurrent(data.numMaxConcurrent);
  skipMode = parseSkipMode(data.selSkipDownloaded);
  // 없어진 'history' 방식으로 저장된 설정은 'record'로 고쳐 저장 (설정 페이지에도 맞게 보이도록)
  if (data.selSkipDownloaded === 'history') chrome.storage.local.set({ selSkipDownloaded: 'record' });
  eraseDownloadList = (data.cbEraseDownloadList ?? DEFAULT_SETTINGS.cbEraseDownloadList) === true;
  downloadDelay = parseDownloadDelay(data.numDownloadDelay);
  // 기록 이전이 진행 중이던 상태로 남아 있으면 (브라우저가 그 사이 꺼짐) 멈춘 것으로 고침. 다시 시작하면 이어서 함
  const savedMigration = data[MIGRATION_STATUS_KEY];
  if (savedMigration && savedMigration.state === 'running' && !migration) {
    chrome.storage.local.set({ [MIGRATION_STATUS_KEY]: Object.assign({}, savedMigration, { state: 'paused', time: Date.now() }) });
  }
  for (const key of Object.keys(data)) {
    if (key.startsWith(FILE_RECORD_PREFIX)) addFileRecordKey(key.substring(FILE_RECORD_PREFIX.length));
    else if (key.startsWith(CREATOR_META_PREFIX)) {
      // 읽기 전에 합친 값이 있으면 그쪽이 더 새것 (그 값은 대기 중 쓰기에도 있음)
      const creatorKey = key.substring(CREATOR_META_PREFIX.length);
      if (!creatorMeta.has(creatorKey) && data[key] && typeof data[key] === 'object') creatorMeta.set(creatorKey, data[key]);
    } else if (key.startsWith(POST_RECORD_PREFIX)) {
      // 읽기 전에 markPost가 먼저 기록했다면 그쪽이 더 새것이므로 덮어쓰지 않음
      const postKey = key.substring(POST_RECORD_PREFIX.length);
      if (!getPostStat(postKey)) setPostStat(postKey, data[key]);
    }
  }
  migrateOldRecords(data);
  debugLog(`받은 파일 기록 ${downloadedFiles.size}개, 예전 형식 기록 ${legacyDownloadedFiles.size}개 불러옴`);
  pumpQueue();
});

// storage 변경 시 동기화
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes.numRetryCount) {
    maxRetry = parseRetryCount(changes.numRetryCount.newValue);
  }
  if (changes.selConflictAction) {
    conflictAction = parseConflictAction(changes.selConflictAction.newValue);
  }
  if (changes.selSkipDownloaded) {
    skipMode = parseSkipMode(changes.selSkipDownloaded.newValue);
  }
  if (changes.cbEraseDownloadList) {
    eraseDownloadList = changes.cbEraseDownloadList.newValue === true;
  }
  // 설정 페이지의 "기록 지우기"(삭제)와 "기록 가져오기"(추가)를 반영
  // (자기가 저장한 항목도 여기로 오지만 이미 같은 상태라 그대로)
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(FILE_RECORD_PREFIX)) continue;
    const fileKey = key.substring(FILE_RECORD_PREFIX.length);
    if (change.newValue === undefined) deleteFileRecordKey(fileKey);
    else addFileRecordKey(fileKey);
  }
  // 게시글 기록도 같은 방식으로 작가별 개수(creatorStats)에 반영 (자기가 저장한 항목은 markPost에서 이미 반영해 그대로)
  for (const [key, change] of Object.entries(changes)) {
    if (!key.startsWith(POST_RECORD_PREFIX)) continue;
    setPostStat(key.substring(POST_RECORD_PREFIX.length), change.newValue);
  }
  // 작가 정보(c:)는 지우기(전체 삭제)만 반영. 쓰는 것은 이 파일뿐
  for (const [key, change] of Object.entries(changes)) {
    if (key.startsWith(CREATOR_META_PREFIX) && change.newValue === undefined) creatorMeta.delete(key.substring(CREATOR_META_PREFIX.length));
  }
  if (changes.numDownloadDelay) {
    downloadDelay = parseDownloadDelay(changes.numDownloadDelay.newValue);
    pumpQueue(); // 간격이 줄었으면 대기 중인 파일을 바로 시작 (걸려 있던 타이머는 그대로 두고 그때 다시 확인)
  }
  if (changes.numMaxConcurrent) {
    maxConcurrent = parseMaxConcurrent(changes.numMaxConcurrent.newValue);
    pumpQueue(); // 제한이 늘어났으면 대기 중인 파일을 바로 시작
  }
});


// === 배치 추적 시스템 ===
// batchId → { tabId, dispatched, lastActivity, notificationText, items: [ { url, filename, status, error, retryCount, downloadId } ] }
const batchMap = new Map();
// downloadId → item (item.batchId로 배치를 찾음. 배치가 없는 다운로드도 동시 다운로드 수 관리를 위해 등록)
const downloadToItemMap = new Map();

// === 다운로드 대기열 ===
// maxConcurrent개까지만 동시에 진행하고, 나머지는 여기서 기다렸다가 앞의 파일이 끝나면 시작
const downloadQueue = [];
// 재시도할 파일은 따로 줄을 세움. 새 파일이 기다리는 동안에는 재시도 파일이 RETRY_SLOTS개 자리만 쓰므로,
// 응답 없는 서버의 파일을 계속 다시 시도하느라 나머지 다운로드가 멈추지 않음 (새 파일이 없으면 모든 자리를 씀)
const retryQueue = [];
const RETRY_SLOTS = 1;
// 짧은 시간에 실패가 몰리면 서버가 요청을 감당하지 못하는 것으로 보고 잠시 새 다운로드를 시작하지 않음
const BURST_WINDOW = 10000; // 이 시간 안에
const BURST_FAILURES = 3; // 이만큼 실패하면
const BURST_PAUSE = 15000; // 이만큼 쉼
const recentFailures = [];
let pausedUntil = 0;
let activeDownloads = 0; // 자리를 차지하고 있는 항목 수 (시작 중, 진행 중). 재시도 대기 중인 항목은 자리를 비움
let activeRetries = 0; // 그중 재시도 중인 항목 수
// 브라우저에 다운로드를 요청하고 아직 downloadId를 받지 못한 항목 (downloadToItemMap에 없으므로 따로 감시)
const startingItems = new Set();


//コンテキスト表示
chrome.contextMenus.create({
  id: "kemo",
  title: chrome.i18n.getMessage("context_menu_save_page"),
  type: "normal",
  contexts: ["page"],
  documentUrlPatterns: [
    "https://kemono.cr/*/user/*",
    "https://pawchive.st/*/user/*",
    "https://pawchive.pw/*/user/*"
  ]
});

// 게시글 페이지에서만: 받은 기록을 무시하고 다시 받기
chrome.contextMenus.create({
  id: "kemo-redownload",
  title: chrome.i18n.getMessage("context_menu_redownload"),
  type: "normal",
  contexts: ["page"],
  documentUrlPatterns: [
    "https://kemono.cr/*/user/*/post/*",
    "https://pawchive.st/*/user/*/post/*",
    "https://pawchive.pw/*/user/*/post/*"
  ]
});

// 작가 페이지 / 게시글 페이지: 이 작가의 받은 기록 지우기 (확인창은 콘텐츠 스크립트가 띄움)
chrome.contextMenus.create({
  id: "kemo-clear-creator",
  title: chrome.i18n.getMessage("context_menu_clear_creator"),
  type: "normal",
  contexts: ["page"],
  documentUrlPatterns: [
    "https://kemono.cr/*/user/*",
    "https://pawchive.st/*/user/*",
    "https://pawchive.pw/*/user/*"
  ]
});

// 選択時のイベント
chrome.contextMenus.onClicked.addListener(function (info, tab) {
  const msg = info.menuItemId === "kemo-redownload"
    ? { message: "getImage", force: true }
    : info.menuItemId === "kemo-clear-creator"
      ? { message: "clearCreatorRecords" }
      : { message: "getImage" };
  if (tab && tab.id !== undefined) {
    chrome.tabs.sendMessage(tab.id, msg);
    return;
  }
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    chrome.tabs.sendMessage(tabs[0].id, msg);
  });
});


// 단축키 추가
browser.commands.onCommand.addListener((command) => {
  if (command === "download") {
    browser.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      browser.tabs.sendMessage(tabs[0].id, { message: "getImage" });
    });
  }
});

// 업데이트 / 설치 시 표시되는 팝업 창
browser.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'update') {
    details.previousVersion

    // 방법 A: 새 탭 열기
    browser.tabs.create({ url: `update-notes.html?prev=${details.previousVersion}` });
  }
});


// === 메시지 핸들러 ===
chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  const tabId = sender.tab?.id;

  if (request.type === "batch-start") {
    // 배치 등록
    batchMap.set(request.batchId, {
      tabId: tabId,
      postKey: request.postKey || null, // "service/user/post" (게시글별 기록용)
      postTitle: typeof request.postTitle === 'string' ? request.postTitle.substring(0, 200) : '', // p: 기록에 같이 저장할 제목
      dispatched: false,
      lastActivity: Date.now(), // 마지막으로 이 배치의 요청을 받은 시각 (BATCH_DISPATCH_TIMEOUT 참고)
      notificationText: request.notificationText || '',
      force: request.force === true, // 받은 기록(건너뛰기)을 무시하고 다시 받기
      items: []
    });
    // 작가 이름은 게시글을 받을 때마다 알려 주므로 c: 기록에 합침 (바뀐 때만 저장)
    const startKey = request.postKey ? creatorKeyOf(request.postKey) : null;
    if (startKey && request.creatorName) mergeCreatorMeta(startKey, { name: request.creatorName });
    // 작가가 있는 사이트도 같이 기억 (설정 페이지의 새 글 확인이 그 사이트 API를 먼저 씀)
    if (startKey) {
      let origin = '';
      try { origin = new URL(sender.tab?.url || '').origin; } catch (error) { /* 탭 주소 없음 */ }
      if (SITE_ORIGINS.includes(origin)) mergeCreatorMeta(startKey, { site: origin });
    }

  } else if (request.type === "download") {
    // 다운로드 실행 및 배치에 등록
    touchBatch(request.batchId);
    downloadAndTrack(request.url, request.filename, request.batchId, request.isText === true, false, request.recordKey);

  } else if (request.type === "blob") {
    // Blob 다운로드 실행 및 배치에 등록
    // 여기서 만든 Blob URL은 항목이 끝나면 finishItem(revokeItemUrl)에서 해제함
    touchBatch(request.batchId);
    const blobUrl = URL.createObjectURL(request.blob);
    downloadAndTrack(blobUrl, request.filename, request.batchId, request.isText === true, true, request.recordKey);

  } else if (request.type === "batch-end") {
    // 배치 내 모든 다운로드 요청 전송 완료
    const batch = batchMap.get(request.batchId);
    if (batch) {
      batch.dispatched = true;
      checkBatchCompletion(request.batchId);
    }

  } else if (request.type === "queue-status") {
    // 작가 일괄 다운로드가 대기열이 줄 때까지 다음 게시글을 미루는 데 사용
    // 재시도 줄은 세지 않음 (재시도할 파일이 쌓여도 다음 게시글은 계속 받음)
    sendResponse({
      queued: downloadQueue.length,
      active: activeDownloads,
      max: maxConcurrent,
      activeRetries: activeRetries,
      retrying: retryQueue.length,
      paused: Math.max(0, pausedUntil - Date.now()),
    });

  } else if (request.type === "batch-status") {
    // 진행 상황 표시용: 게시글 하나 다운로드의 완료 수, 작가 일괄 다운로드 완료 대기 중의 남은 파일과 상태
    // total / done은 결과 알림과 같은 기준 (이미지 / 첨부파일이 있으면 본문 텍스트 파일은 세지 않음)
    // remaining / retrying / waitingTurn은 끝나지 않은 모든 항목 기준 (본문 텍스트 파일 포함)
    // 파일별 목록(files)은 디버그 로그용이라 detail: true로 요청했을 때만 만듦
    const detail = request.detail === true;
    const files = detail ? [] : null;
    let total = 0;
    let done = 0;
    let remaining = 0; // 끝나지 않은 항목
    let retrying = 0; // 끝나지 않은 항목 중 재시도한 적이 있는 항목
    let waiting = 0; // 끝나지 않은 항목 중 차례를 기다리는 항목 (queued / retrying)
    // batchMap에 없는 배치. 이미 끝나 결과(batch-result)를 보낸 직후이거나, 아직 batch-start가 오지 않았거나,
    // 백그라운드가 다시 시작되어 잃어버린 배치. 콘텐츠 스크립트는 여러 번 연속으로 없을 때만 잃어버린 것으로 봄
    const unknownIds = [];
    for (const batchId of request.batchIds || []) {
      const batch = batchMap.get(batchId);
      if (!batch) {
        unknownIds.push(batchId);
        continue;
      }
      const c = batchCounts(batch, files);
      total += c.total;
      done += c.done;
      remaining += c.remaining;
      retrying += c.retrying;
      waiting += c.waiting;
    }
    const response = {
      maxRetry: maxRetry,
      total: total,
      done: done,
      remaining: remaining,
      retrying: retrying,
      waitingTurn: remaining > 0 && waiting === remaining, // 받는 파일 없이 모두 차례를 기다리는 중
      paused: Math.max(0, pausedUntil - Date.now()),
      unknownIds: unknownIds,
    };
    if (detail) response.files = files;
    sendResponse(response);

  } else if (request.type === "cancel-batches") {
    // 작가 일괄 다운로드 취소: 해당 배치의 남은 파일을 모두 취소
    cancelBatches(request.batchIds || []);

  } else if (request.type === "creator-status") {
    // 작가 목록 화면의 표시용과 작가 일괄 다운로드의 제외 단어 기본값용
    // 요청한 작가("service/user") 중 기록이 있거나 작가별 제외 단어가 있는 작가만
    //   { complete, partial, failed, lastTime, excludeKeywords?, newCheck? } (newCheck는 마지막 다운로드 뒤에 시작한 확인만)
    const result = {};
    for (const key of Array.isArray(request.keys) ? request.keys : []) {
      const stats = creatorStats.get(key);
      const meta = creatorMeta.get(key);
      const hasKeywords = !!meta && typeof meta.excludeKeywords === 'string';
      if (!stats && !hasKeywords) continue;
      const entry = stats ? creatorStatsSummary(stats) : { complete: 0, partial: 0, failed: 0, lastTime: 0 };
      if (hasKeywords) entry.excludeKeywords = meta.excludeKeywords;
      if (stats && meta && meta.newCheck && meta.newCheck.time >= entry.lastTime) entry.newCheck = meta.newCheck;
      result[key] = entry;
    }
    sendResponse(result);

  } else if (request.type === "creator-meta") {
    // 작가 이름 / 작가별 제외 단어 / 새 게시글 확인 결과 (콘텐츠 스크립트와 설정 페이지가 보냄. 응답 없음)
    mergeCreatorMeta(request.key, { name: request.name, excludeKeywords: request.excludeKeywords, newCheck: request.newCheck, site: request.site });

  } else if (request.type === "clear-creator-records") {
    // 작가 한 명의 기록 지우기 (저장소 읽기 / 쓰기가 비동기라 sendResponse로는 답하지 않음)
    // 결과는 보낸 쪽으로 따로 보냄: 탭(콘텐츠 스크립트)이면 tabs.sendMessage, 설정 페이지면 runtime.sendMessage
    const key = typeof request.key === "string" ? request.key : "";
    const requestId = request.requestId;
    const reply = (result) => {
      const msg = { type: "clear-creator-records-result", key: key, requestId: requestId, ...result };
      if (tabId !== undefined && request.source !== "settings") browser.tabs.sendMessage(tabId, msg).catch(() => {});
      else browser.runtime.sendMessage(msg).catch(() => {});
    };
    if (!CREATOR_KEY_PATTERN.test(key)) {
      reply({ ok: false, posts: 0, files: 0 });
    } else {
      browser.storage.local.get(null)
        .then((data) => clearCreatorRecords(key, data))
        .then((result) => reply({ ok: true, ...result }))
        .catch((error) => {
          console.error("clear-creator-records failed", error);
          reply({ ok: false, posts: 0, files: 0 });
        });
    }

  } else if (request.type === "migration-start") {
    // 설정 페이지의 "기록 이전" 버튼: 사이트 탭을 찾거나 열어서 콘텐츠 스크립트에 이전을 맡김 (아래 "기록 이전" 참고)
    startMigration();

  } else if (request.type === "migration-cancel") {
    cancelMigration();

  } else if (request.type === "migration-check") {
    // 콘텐츠 스크립트가 불러와질 때: 이 탭에서 진행 중이던 기록 이전이 있으면 이어서 함 (탭 새로고침 뒤)
    sendResponse({ resume: !!(migration && tabId !== undefined && migration.tabId === tabId) });

  } else if (request.type === "migration-begin") {
    // 이전할 게시글 키 목록 (p: 기록 전부, 정렬). 콘텐츠 스크립트가 커서 뒤부터 처리함
    sendResponse(beginMigration(tabId, request));

  } else if (request.type === "migration-files") {
    // 게시글 하나의 파일 목록 (지금 설정으로 만든 저장 경로 + 새 형식 키)
    queueMigrationFiles(tabId, request);

  } else if (request.type === "migration-end") {
    endMigration(tabId, request);

  } else if (request.type === "set") {
    chrome.runtime.openOptionsPage(); //background.jsから発火する必要がある
  }

  // 응답(sendResponse)은 모두 위에서 바로 보내므로 true를 돌려주지 않음.
  // true를 돌려주면 응답이 필요 없는 메시지(download 등)마다 "Promised response ... went out of scope" 오류가 남
});


// === 받은 파일 기록 ===
// 저장 경로 기준 (Windows는 대소문자를 구분하지 않고 구분자가 \\ 일 수 있으므로 통일)
function downloadedKey(filename) {
  return filename.replace(/\\/g, '/').toLowerCase();
}

// 예전 한 덩어리 기록(downloadedFiles 배열, downloadedPosts 객체)을 항목별 키로 옮기고 지움
function migrateOldRecords(data) {
  const writes = {};
  if (Array.isArray(data.downloadedFiles)) {
    for (const fileKey of data.downloadedFiles) {
      if (typeof fileKey !== 'string') continue;
      addFileRecordKey(fileKey);
      writes[FILE_RECORD_PREFIX + fileKey] = 1;
    }
  }
  if (data.downloadedPosts && typeof data.downloadedPosts === 'object') {
    for (const [postKey, record] of Object.entries(data.downloadedPosts)) {
      if (record && typeof record.status === 'string') writes[POST_RECORD_PREFIX + postKey] = record;
    }
  }
  if (data.downloadedFiles === undefined && data.downloadedPosts === undefined) return;
  debugLog(`예전 기록 옮김: ${Object.keys(writes).length}개`);
  chrome.storage.local.set(writes, () => {
    chrome.storage.local.remove(['downloadedFiles', 'downloadedPosts']);
  });
}

// 파일마다 저장하면 일괄 다운로드 때 너무 자주 쓰므로 바뀐 항목만 모아서 저장
function scheduleSaveRecords() {
  if (saveRecordsTimer) return;
  saveRecordsTimer = setTimeout(() => {
    saveRecordsTimer = null;
    const writes = Object.assign({}, pendingRecordWrites);
    const removals = Array.from(pendingRecordRemovals);
    for (const key of Object.keys(pendingRecordWrites)) delete pendingRecordWrites[key];
    pendingRecordRemovals.clear();
    if (Object.keys(writes).length > 0) chrome.storage.local.set(writes);
    if (removals.length > 0) chrome.storage.local.remove(removals);
  }, 2000);
}

function writeRecord(key, value) {
  pendingRecordRemovals.delete(key);
  pendingRecordWrites[key] = value;
  scheduleSaveRecords();
}

function removeRecord(key) {
  delete pendingRecordWrites[key];
  pendingRecordRemovals.add(key);
  scheduleSaveRecords();
}

// f:를 뗀 파일 기록 키를 형식에 맞는 Set에 넣음 / 뺌 (새 형식이면 downloadedFiles, 아니면 legacyDownloadedFiles)
function addFileRecordKey(fileKey) {
  if (isFileRecordKey(fileKey)) downloadedFiles.add(fileKey);
  else legacyDownloadedFiles.add(fileKey);
}

function deleteFileRecordKey(fileKey) {
  if (isFileRecordKey(fileKey)) downloadedFiles.delete(fileKey);
  else legacyDownloadedFiles.delete(fileKey);
}

// 다운로드 요청의 recordKey가 쓸 수 있는 새 형식 키인지 확인. 배치의 게시글 키와 맞지 않으면 버림
function validRecordKey(recordKey, batch) {
  if (!isFileRecordKey(recordKey)) return null;
  if (batch && batch.postKey && !recordKey.startsWith(batch.postKey + '/')) return null;
  return recordKey;
}

// 항목의 결과를 파일 기록에 반영. 성공하면 새 형식 키(item.recordKey)만 씀 (값 1)
// 실패 / 취소면 그 파일의 기록을 지움 (새 형식 키와, 같은 저장 경로의 예전 형식 키)
// recordKey가 없는 요청(업데이트 전에 열린 탭의 콘텐츠 스크립트 등)만 예전처럼 저장 경로 키를 씀 (건너뛰기가 계속 되도록)
function markDownloaded(item, done) {
  const recordKey = item.recordKey;
  const legacyKey = downloadedKey(item.filename);
  if (done) {
    if (recordKey) {
      if (downloadedFiles.has(recordKey)) return;
      downloadedFiles.add(recordKey);
      writeRecord(FILE_RECORD_PREFIX + recordKey, 1);
    } else if (!legacyDownloadedFiles.has(legacyKey)) {
      legacyDownloadedFiles.add(legacyKey);
      writeRecord(FILE_RECORD_PREFIX + legacyKey, 1);
    }
    return;
  }
  if (recordKey && downloadedFiles.has(recordKey)) {
    downloadedFiles.delete(recordKey);
    removeRecord(FILE_RECORD_PREFIX + recordKey);
  }
  if (legacyDownloadedFiles.has(legacyKey)) {
    legacyDownloadedFiles.delete(legacyKey);
    removeRecord(FILE_RECORD_PREFIX + legacyKey);
  }
}

// 이미 받은 파일인지 ("record" 방식에서만). 새 형식 키 또는 예전 형식(저장 경로) 키 중 하나라도 있으면 받은 것으로 봄
// 반환: false / 'record'(새 형식 키) / 'legacy'(예전 형식 키)
function isAlreadyDownloaded(item) {
  if (skipMode !== 'record') return false;
  if (item.recordKey && downloadedFiles.has(item.recordKey)) return 'record';
  if (legacyDownloadedFiles.has(downloadedKey(item.filename))) return 'legacy';
  return false;
}

// === 작가 한 명의 기록 지우기 ===
// 지울 대상: "p:<creatorKey>/..." 전부, 새 형식 "f:<creatorKey>/..." 전부, 그리고 값이 "<creatorKey>/..." 문자열인 예전 형식 "f:" 기록
// (값이 1인 예전 f: 기록은 어느 작가 것인지 알 수 없어 지우지 못함. 기록 이전으로 새 형식으로 바꾸면 지울 수 있음)
// data는 storage.local 전체. 아직 저장되지 않은 대기 중 쓰기(pendingRecordWrites)도 함께 처리함
// 반환: { posts: 지운 게시글 기록 수, files: 지운 파일 기록 수 }
async function clearCreatorRecords(creatorKey, data) {
  const prefix = creatorKey + '/';
  const removeKeys = [];
  let posts = 0;
  let files = 0;
  const seen = new Set();
  const visit = (key, value) => {
    if (seen.has(key)) return;
    if (key.startsWith(POST_RECORD_PREFIX) && key.startsWith(POST_RECORD_PREFIX + prefix)) {
      seen.add(key);
      removeKeys.push(key);
      posts++;
    } else if (key === CREATOR_META_PREFIX + creatorKey) {
      seen.add(key);
      removeKeys.push(key); // 작가 정보도 함께 지움 (개수에는 넣지 않음)
    } else if (key.startsWith(FILE_RECORD_PREFIX)) {
      const fileKey = key.substring(FILE_RECORD_PREFIX.length);
      const isNew = isFileRecordKey(fileKey);
      if (isNew ? !fileKey.startsWith(prefix) : !(typeof value === 'string' && value.startsWith(prefix))) return;
      seen.add(key);
      removeKeys.push(key);
      files++;
    }
  };
  for (const [key, value] of Object.entries(data)) visit(key, value);
  for (const [key, value] of Object.entries(pendingRecordWrites)) visit(key, value);
  // data를 읽은 뒤에 저장된 새 형식 키도 빠뜨리지 않도록 메모리의 기록도 확인
  for (const fileKey of downloadedFiles) {
    if (fileKey.startsWith(prefix)) visit(FILE_RECORD_PREFIX + fileKey, 1);
  }
  // 저장 전 대기 중인 쓰기는 취소 (그대로 두면 지운 뒤에 다시 저장됨)
  for (const key of removeKeys) delete pendingRecordWrites[key];
  creatorMeta.delete(creatorKey);
  if (removeKeys.length > 0) await browser.storage.local.remove(removeKeys);
  // storage.onChanged로도 반영되지만 바로 맞춰 둠 (같은 처리를 다시 해도 변하지 않음)
  for (const key of removeKeys) {
    if (key.startsWith(POST_RECORD_PREFIX)) setPostStat(key.substring(POST_RECORD_PREFIX.length), null);
    else if (key.startsWith(CREATOR_META_PREFIX)) continue;
    else {
      const fileKey = key.substring(FILE_RECORD_PREFIX.length);
      deleteFileRecordKey(fileKey);
      migrationMatchedLegacy.delete(fileKey);
    }
  }
  return { posts: posts, files: files };
}

// 작가 정보(c:)에 값을 합쳐 저장. 달라진 것이 없으면 저장하지 않음
//   name: 비어 있지 않은 문자열일 때만 반영
//   excludeKeywords: 문자열이면 작가별 제외 단어로 저장 (빈 문자열 = 제외 없음), null이면 지움 (공용 단어를 씀), 그 밖에는 무시
//   site: SITE_ORIGINS 중 하나일 때만 반영 (작가가 있는 사이트)
//   newCheck: { time, count, words } 새 게시글 확인 결과. 이 작가의 마지막 다운로드보다 먼저 시작한 확인이나 저장된 것보다 오래된 확인은 무시
// 예전 버전이 쓰던 postCount / countTime은 다음에 저장할 때 뺌
const CREATOR_KEYWORDS_MAX = 1000;
function mergeCreatorMeta(creatorKey, patch) {
  if (typeof creatorKey !== 'string' || !CREATOR_KEY_PATTERN.test(creatorKey)) return false;
  const old = creatorMeta.get(creatorKey) || {};
  const next = Object.assign({}, old);
  delete next.postCount;
  delete next.countTime;
  let changed = false;
  const name = typeof patch.name === 'string' ? patch.name.trim().substring(0, 200) : '';
  if (name && name !== old.name) {
    next.name = name;
    changed = true;
  }
  if (typeof patch.site === 'string' && SITE_ORIGINS.includes(patch.site) && patch.site !== old.site) {
    next.site = patch.site;
    changed = true;
  }
  if (patch.excludeKeywords === null) {
    if (typeof old.excludeKeywords === 'string') {
      delete next.excludeKeywords;
      changed = true;
    }
  } else if (typeof patch.excludeKeywords === 'string') {
    const keywords = patch.excludeKeywords.trim().substring(0, CREATOR_KEYWORDS_MAX);
    if (keywords !== old.excludeKeywords) {
      next.excludeKeywords = keywords;
      changed = true;
    }
  }
  const check = patch.newCheck;
  if (check && typeof check === 'object') {
    const time = Number(check.time);
    const count = Number(check.count);
    const words = typeof check.words === 'string' ? check.words.substring(0, CREATOR_KEYWORDS_MAX) : '';
    const stats = creatorStats.get(creatorKey);
    const lastTime = stats ? creatorStatsSummary(stats).lastTime : 0;
    const valid = Number.isFinite(time) && time > 0 && Number.isInteger(count) && count >= 0 && count <= NEW_POST_PAGE_SIZE;
    if (valid && time >= lastTime && !(old.newCheck && old.newCheck.time > time)) {
      next.newCheck = { time: time, count: count, words: words };
      changed = true;
    }
  }
  if (!changed) return false;
  creatorMeta.set(creatorKey, next);
  writeRecord(CREATOR_META_PREFIX + creatorKey, next);
  return true;
}

// 작가의 게시글 기록이 새로 생기면(다시 받음) 저장해 둔 새 게시글 확인 결과는 버림
function dropNewPostCheck(creatorKey) {
  const meta = creatorKey && creatorMeta.get(creatorKey);
  if (!meta || !meta.newCheck) return;
  const next = Object.assign({}, meta);
  delete next.newCheck;
  creatorMeta.set(creatorKey, next);
  writeRecord(CREATOR_META_PREFIX + creatorKey, next);
}

// 게시글 하나(배치)의 결과 기록. 받을 파일이 없던 게시글은 기록하지 않음
function markPost(postKey, success, failed, title) {
  const status = failed === 0 ? 'complete' : success > 0 ? 'partial' : 'failed';
  const record = { status: status, time: Date.now() };
  if (typeof title === 'string' && title) record.title = title; // 다운로드 기록 탭 표시용 (제목을 모르면 넣지 않음)
  setPostStat(postKey, record); // 저장은 2초 뒤에 모아서 하므로 작가별 개수는 지금 바로 반영
  writeRecord(POST_RECORD_PREFIX + postKey, record);
  dropNewPostCheck(creatorKeyOf(postKey));
}

// === 작가별 게시글 기록 개수 (creatorStats) ===
const POST_STATUSES = ['complete', 'partial', 'failed'];

// "service/user/post" → "service/user". 형식이 맞지 않으면 null
function creatorKeyOf(postKey) {
  const slash = postKey.lastIndexOf('/');
  return slash > 0 && postKey.indexOf('/') < slash ? postKey.substring(0, slash) : null;
}

function getPostStat(postKey) {
  const creatorKey = creatorKeyOf(postKey);
  const stats = creatorKey && creatorStats.get(creatorKey);
  return stats ? stats.posts.get(postKey) || null : null;
}

// 게시글 하나의 기록을 작가별 개수에 반영. record가 없거나 올바르지 않으면 지운 것으로 봄
// 같은 기록이 다시 와도(자기가 저장한 항목의 onChanged 등) 개수가 바뀌지 않음
function setPostStat(postKey, record) {
  const creatorKey = creatorKeyOf(postKey);
  if (!creatorKey) return;
  const valid = record && POST_STATUSES.includes(record.status);
  let stats = creatorStats.get(creatorKey);
  const old = stats ? stats.posts.get(postKey) : null;
  if (!valid) {
    if (!old) return;
    stats[old.status]--;
    stats.posts.delete(postKey);
    if (stats.posts.size === 0) creatorStats.delete(creatorKey);
    else if (old.time >= stats.lastTime) stats.lastTimeDirty = true;
    return;
  }
  const time = Number(record.time) || 0;
  if (old && old.status === record.status && old.time === time) return;
  if (!stats) {
    stats = { complete: 0, partial: 0, failed: 0, lastTime: 0, lastTimeDirty: false, posts: new Map() };
    creatorStats.set(creatorKey, stats);
  }
  if (old) {
    stats[old.status]--;
    // 같은 게시글의 기록 시각이 줄어든 경우(가져오기로 예전 기록을 덮어씀)에도 lastTime이 맞도록
    if (old.time >= stats.lastTime && time < old.time) stats.lastTimeDirty = true;
  }
  stats[record.status]++;
  stats.posts.set(postKey, { status: record.status, time: time });
  if (time > stats.lastTime) stats.lastTime = time;
}

// creator-status 응답용 요약 (지워진 기록 때문에 lastTime을 다시 계산해야 하면 여기서 계산)
function creatorStatsSummary(stats) {
  if (stats.lastTimeDirty) {
    let lastTime = 0;
    for (const post of stats.posts.values()) if (post.time > lastTime) lastTime = post.time;
    stats.lastTime = lastTime;
    stats.lastTimeDirty = false;
  }
  return { complete: stats.complete, partial: stats.partial, failed: stats.failed, lastTime: stats.lastTime };
}


// === 배치 진행 상황 집계와 푸시 ===
// 배치 하나의 개수를 셈. batch-status 응답과 batch-progress 푸시가 같은 기준을 쓰도록 한 곳에 둠
// total / done은 결과 알림과 같은 기준 (이미지 / 첨부파일이 있으면 본문 텍스트 파일은 세지 않음)
// remaining / retrying / waiting은 끝나지 않은 모든 항목 기준 (본문 텍스트 파일 포함)
// files(배열)를 넘기면 파일별 상태를 채움 (디버그 로그용)
function batchCounts(batch, files = null) {
  const now = Date.now();
  const hasMedia = batch.items.some(item => !item.isText);
  let total = 0, done = 0, remaining = 0, retrying = 0, waiting = 0;
  for (const item of batch.items) {
    const finished = item.status === 'complete' || item.status === 'failed' || item.status === 'cancelled';
    if (!(hasMedia && item.isText)) {
      total++;
      if (finished) done++;
    }
    if (finished) continue;
    remaining++;
    if (item.retryCount > 0) retrying++;
    if (item.status === 'queued' || item.status === 'retrying') waiting++;
    if (!files) continue;
    const trying = item.status === 'starting' || item.status === 'in_progress';
    const tryTime = item.tryTime + (trying && item.attemptStartedAt ? now - item.attemptStartedAt : 0);
    files.push({ filename: item.filename, status: item.paused && item.status === 'in_progress' ? 'paused' : item.status, retryCount: item.retryCount, tryTime: tryTime });
  }
  return { total, done, remaining, retrying, waiting };
}

// 같은 배치로 보내는 batch-progress 사이의 최소 간격 (ms). 마지막 변화는 이 시간 뒤에 한 번 보냄 (trailing)
const BATCH_PUSH_INTERVAL = 500;

// 항목 상태가 바뀔 때 부름. 배치마다 타이머를 하나만 두고, 타이머가 도는 동안의 변화는 한 번의 푸시로 합침
function scheduleBatchPush(batchId) {
  const batch = batchId ? batchMap.get(batchId) : undefined;
  if (!batch || !batch.tabId || batch.pushTimer) return;
  batch.pushTimer = setTimeout(() => {
    batch.pushTimer = null;
    if (batchMap.get(batchId) !== batch) return; // 그 사이 정리됨
    const c = batchCounts(batch);
    // 탭이 닫혔어도 상관없음 (결과는 batch-result가 따로 처리)
    chrome.tabs.sendMessage(batch.tabId, {
      type: 'batch-progress',
      batchId: batchId,
      total: c.total,
      done: c.done,
      remaining: c.remaining,
      retrying: c.retrying,
      waitingTurn: c.remaining > 0 && c.waiting === c.remaining,
      paused: Math.max(0, pausedUntil - Date.now()),
    }).catch(() => { });
  }, BATCH_PUSH_INTERVAL);
}

// 모든 배치에 푸시 (새 다운로드를 쉬기 시작하는 등 개별 항목이 아닌 전체 상태가 바뀔 때)
function scheduleAllBatchPushes() {
  for (const batchId of batchMap.keys()) scheduleBatchPush(batchId);
}


// === 다운로드 실행 및 배치 추적 ===
// ownsBlobUrl: url이 백그라운드에서 직접 만든 Blob URL이라 항목이 끝나면 해제해야 함 (blob 메시지)
// recordKey: 콘텐츠 스크립트가 만든 새 형식 파일 기록 키 "service/user/post/<id>" (shared.js의 fileRecordId 참고)
function downloadAndTrack(url, filename, batchId, isText = false, ownsBlobUrl = false, recordKey = null) {
  // download()는 비동기라 batch-end가 먼저 도착할 수 있으므로, 대기열에 넣기 전에 동기적으로 배치에 등록
  // (나중에 등록하면 완료 검사에서 누락되어 "0개 파일 완료" 같은 잘못된 알림이 뜸)
  const batch = batchId ? batchMap.get(batchId) : undefined;
  const item = {
    url: url,
    filename: filename,
    batchId: batch ? batchId : null,
    isText: isText, // 게시글 본문 텍스트 파일
    ownsBlobUrl: ownsBlobUrl,
    recordKey: validRecordKey(recordKey, batch),
    status: 'queued',
    error: null,
    retryCount: 0,
    tryTime: 0, // 지금까지 받기를 시도한 시간 합계 (ms). RETRY_WINDOW 참고
    downloadId: null,
    holdsSlot: false
  };
  if (batch) {
    batch.items.push(item);
    scheduleBatchPush(batchId);
  }

  // 이미 취소된 배치에 늦게 도착한 파일
  if (batch && batch.cancelled) {
    item.cancelled = true;
    finishItem(item, 'cancelled', 'CANCELLED');
    return;
  }

  // 이미 받은 파일이면 다운로드하지 않고 성공으로 처리 (메모리의 기록만 보므로 바로 확인됨)
  const alreadyDownloaded = batch && batch.force ? false : isAlreadyDownloaded(item);
  if (alreadyDownloaded) {
    debugLog(`건너뜀 (이미 받음, ${alreadyDownloaded === 'legacy' ? '예전 형식 기록' : '기록'}): ${filename}`);
    // 예전 형식 기록으로 건너뛴 파일은 새 형식 키도 써 둠 (조금씩 새 형식으로 옮겨짐. 예전 키는 다른 게시글도 쓸 수 있어 그대로 둠)
    if (alreadyDownloaded === 'legacy' && item.recordKey) markDownloaded(item, true);
    item.status = 'complete';
    item.skipped = true;
    scheduleBatchPush(item.batchId);
    revokeItemUrl(item); // finishItem을 거치지 않으므로 여기서 해제
    if (item.batchId) checkBatchCompletion(item.batchId);
    return;
  }

  downloadQueue.push(item);
  debugLog(`대기열 추가: ${filename} (대기 ${downloadQueue.length}개, 진행 ${activeDownloads}/${maxConcurrent})`);
  pumpQueue();
}

// 배치들의 남은 파일을 취소. 앞으로 이 배치로 들어오는 파일도 바로 취소됨
function cancelBatches(batchIds) {
  debugLog(`배치 ${batchIds.length}개 취소 요청`);
  // 1단계: 취소 표시를 하고 대기 중인 항목을 모음 (finishItem → cleanupBatch가 batch.items를 지울 수 있으므로 복사본으로 순회)
  const waiting = [];
  const others = [];
  for (const batchId of batchIds) {
    const batch = batchMap.get(batchId);
    if (!batch) continue;
    batch.cancelled = true;
    for (const item of batch.items.slice()) {
      if (item.status === 'complete' || item.status === 'failed' || item.status === 'cancelled') continue;
      item.cancelled = true;
      if (item.status === 'queued' || item.status === 'retrying') waiting.push(item);
      else others.push(item);
    }
  }
  // 2단계: 대기열은 한 번만 걸러냄 (항목마다 indexOf + splice 하지 않음). finishItem의 pumpQueue가 취소 대상을 시작하지 않도록 먼저 뺌
  if (waiting.length > 0) {
    const waitingSet = new Set(waiting);
    for (const queue of [downloadQueue, retryQueue]) {
      let kept = 0;
      for (const queued of queue) if (!waitingSet.has(queued)) queue[kept++] = queued;
      queue.length = kept;
    }
    // 아직 시작 전이거나 재시도 대기 중 → 바로 취소 처리
    for (const item of waiting) finishItem(item, 'cancelled', 'CANCELLED');
  }
  for (const item of others) cancelItem(item);
}

// 이미 취소 표시(item.cancelled)가 된 진행 중 항목의 브라우저 다운로드를 취소
function cancelItem(item) {
  if (item.status === 'in_progress' && item.downloadId !== null) {
    // 진행 중 → 브라우저 다운로드를 취소. onChanged(USER_CANCELED)에서 취소로 확정됨
    // (알림이 오지 않으면 checkStalledDownloads가 CANCEL_CONFIRM_TIMEOUT 뒤에 확정)
    item.cancelRequestedAt = Date.now();
    browser.downloads.cancel(item.downloadId).catch((error) => {
      console.warn('Download cancel failed:', error);
      finishItem(item, 'cancelled', 'CANCELLED');
    });
  }
  // 'starting'은 download()가 끝난 뒤 startDownload에서 취소함 (끝나지 않으면 checkStalledDownloads에서 START_TIMEOUT 뒤에 처리)
}

// 재시도 대기가 끝난 항목을 재시도 줄 맨 뒤에 넣음 (기다리는 동안 취소됐으면 cancelItem에서 이미 처리됨)
function requeueItem(item) {
  if (item.cancelled || item.status !== 'retrying') return;
  item.status = 'queued';
  scheduleBatchPush(item.batchId);
  retryQueue.push(item);
  debugLog(`재시도 줄 추가: ${item.filename} (재시도 줄 ${retryQueue.length}개, 대기 ${downloadQueue.length}개, 진행 ${activeDownloads}/${maxConcurrent})`);
  pumpQueue();
}

// 자리가 남아 있는 만큼 파일을 시작. 재시도 파일은 새 파일이 기다리는 동안 RETRY_SLOTS개 자리까지만 씀
function pumpQueue() {
  if (Date.now() < pausedUntil) return; // 실패가 몰려 잠시 쉬는 중 (끝나면 타이머와 감시에서 다시 부름)
  while (activeDownloads < maxConcurrent) {
    const retryAllowed = retryQueue.length > 0 && (activeRetries < RETRY_SLOTS || downloadQueue.length === 0);
    if (!retryAllowed && downloadQueue.length === 0) break;
    // 직전 시작과 downloadDelay 이상 간격을 둠 (재시도 포함). 모자라면 타이머를 하나만 걸고 나감
    const wait = lastStartAt + downloadDelay - Date.now();
    if (downloadDelay > 0 && wait > 0) {
      if (!pumpTimer) {
        pumpTimer = setTimeout(() => {
          pumpTimer = null;
          pumpQueue();
        }, wait);
      }
      return;
    }
    const item = retryAllowed ? retryQueue.shift() : downloadQueue.shift();
    lastStartAt = Date.now();
    item.holdsSlot = true;
    activeDownloads++;
    item.retrySlot = item.retryCount > 0;
    if (item.retrySlot) activeRetries++;
    startDownload(item);
  }
}

// 실패를 기록하고, BURST_WINDOW 안에 BURST_FAILURES개 이상이면 BURST_PAUSE 동안 새 다운로드를 시작하지 않음
function noteFailure() {
  const now = Date.now();
  recentFailures.push(now);
  while (recentFailures.length > 0 && now - recentFailures[0] > BURST_WINDOW) recentFailures.shift();
  if (recentFailures.length < BURST_FAILURES || now < pausedUntil) return;
  pausedUntil = now + BURST_PAUSE;
  recentFailures.length = 0;
  scheduleAllBatchPushes(); // paused 값이 바뀜
  debugLog(`${BURST_WINDOW / 1000}초 안에 실패 ${BURST_FAILURES}개 이상 → 서버가 요청을 감당하지 못하는 것으로 보고 ${BURST_PAUSE / 1000}초 동안 새 다운로드를 시작하지 않음`);
  setTimeout(pumpQueue, BURST_PAUSE);
}

// 항목이 차지하던 자리를 비움
function releaseSlot(item) {
  if (!item.holdsSlot) return;
  item.holdsSlot = false;
  activeDownloads--;
  if (item.retrySlot) {
    item.retrySlot = false;
    activeRetries--;
  }
}

async function startDownload(item) {
  // 대기열에 있는 동안 취소된 경우 (보통은 cancelItem에서 대기열에서 빼므로 오지 않음)
  if (item.cancelled) {
    if (item.status !== 'cancelled') finishItem(item, 'cancelled', 'CANCELLED');
    return;
  }
  item.status = 'starting';
  scheduleBatchPush(item.batchId);
  item.attemptStartedAt = Date.now();
  item.attempt = (item.attempt || 0) + 1; // START_TIMEOUT으로 포기한 시도가 늦게 끝났는지 구분
  const attempt = item.attempt;
  startingItems.add(item);
  let downloadId;
  try {
    downloadId = await browser.downloads.download({
      url: item.url,
      filename: item.filename,
      saveAs: false,
      conflictAction: conflictAction,
    });
  } catch (error) {
    if (item.attempt !== attempt) return; // 이미 포기한 시도
    startingItems.delete(item);
    console.error('Download start failed:', error);
    // 다운로드 시작 자체가 실패한 경우에도 배치에 기록
    if (item.cancelled) finishItem(item, 'cancelled', 'CANCELLED');
    else finishItem(item, 'failed', item.retryCount > 0 ? item.error : 'DOWNLOAD_START_FAILED');
    return;
  }

  if (item.attempt !== attempt) {
    // 시작이 너무 오래 걸려 이미 포기한 시도가 이제야 시작됨 → 이 다운로드는 취소 (항목은 재시도 중이거나 끝남)
    debugLog(`늦게 시작된 다운로드 취소 #${downloadId}: ${item.filename}`);
    browser.downloads.cancel(downloadId).catch(() => { });
    return;
  }
  startingItems.delete(item);
  item.downloadId = downloadId;
  item.status = 'in_progress';
  scheduleBatchPush(item.batchId);
  item.lastBytes = 0;
  item.lastProgressAt = Date.now();
  downloadToItemMap.set(downloadId, item);
  debugLog(`시작 #${downloadId}: ${item.filename}${item.retryCount > 0 ? ` (재시도 ${item.retryCount}/${maxRetry})` : ''}`);

  // 시작하는 동안 취소됨 → 바로 취소 (onChanged에서 취소로 확정)
  if (item.cancelled) {
    browser.downloads.cancel(downloadId).catch(() => finishItem(item, 'cancelled', 'CANCELLED'));
    return;
  }

  // 서버가 바로 오류를 주면 onChanged가 위 매핑 등록보다 먼저 올 수 있음 → 보관해 둔 이벤트를 지금 처리
  const early = earlyDeltas.get(downloadId);
  if (early) {
    earlyDeltas.delete(downloadId);
    debugLog(`선행 이벤트 처리 #${downloadId}: ${early.complete ? 'complete' : early.reason}`);
    applyDelta(downloadId, early.complete, early.reason);
  }
}

// 항목을 완료/실패로 확정하고, 차지하던 자리를 비워 다음 파일을 시작
function finishItem(item, status, error = null) {
  item.status = status;
  item.error = error;
  scheduleBatchPush(item.batchId);
  debugLog(`${status === 'complete' ? '완료' : status === 'cancelled' ? '취소' : '실패'}${item.downloadId !== null ? ` #${item.downloadId}` : ''}: ${item.filename}${error ? ` (${error})` : ''}`);
  markDownloaded(item, status === 'complete');
  if (item.downloadId !== null) {
    downloadToItemMap.delete(item.downloadId);
    // 설정(cbEraseDownloadList)이 켜져 있으면 받기에 성공한 파일을 브라우저 다운로드 목록에서 지움 (디스크의 파일은 그대로)
    if (status === 'complete' && eraseDownloadList) {
      browser.downloads.erase({ id: item.downloadId }).catch((error) => console.warn('Download list erase failed:', error));
    }
  }
  releaseSlot(item);
  revokeItemUrl(item);
  if (item.batchId) checkBatchCompletion(item.batchId);
  pumpQueue();
}

// 백그라운드가 만든 Blob URL(Firefox의 본문 텍스트 파일)을 해제. 해제하지 않으면 Blob이 백그라운드 메모리에 계속 남음
// 끝난 항목(complete / failed / cancelled)은 다시 시도하지 않으므로 여기서 해제해도 안전함
// (retryOrFail은 아직 끝나지 않은 항목에서만 불리고, requeueItem은 'retrying' 상태만 다시 넣음)
function revokeItemUrl(item) {
  if (!item.ownsBlobUrl || item.urlRevoked || typeof item.url !== 'string' || !item.url.startsWith('blob:')) return;
  item.urlRevoked = true; // finishItem이 같은 항목에 두 번 불려도 한 번만 해제
  URL.revokeObjectURL(item.url);
}

// ✅ 성공 완료. onChanged와 startDownload의 상태 확인 양쪽에서 불릴 수 있으므로,
// 매핑이 이미 지워졌으면(먼저 처리됨) 아무것도 하지 않음
function handleDownloadComplete(downloadId) {
  const item = downloadToItemMap.get(downloadId);
  if (!item) return;
  finishItem(item, 'complete');
}

// ❌ 에러 또는 중단 발생
function handleDownloadError(downloadId, errorReason) {
  const item = downloadToItemMap.get(downloadId);
  if (!item) return;

  // 일괄 다운로드 취소 → 재시도하지 않고 취소로 확정
  if (item.cancelled) {
    finishItem(item, 'cancelled', 'CANCELLED');
    return;
  }

  // 멈춰서 확장이 직접 취소한 경우 → 아래에서 재시도
  if (item.stalled) {
    item.stalled = false;
    errorReason = 'STALLED';
  } else if (errorReason === 'USER_CANCELED') {
    // 사용자가 의도적으로 취소한 경우 → 재시도하지 않음
    finishItem(item, 'failed', 'USER_CANCELED');
    return;
  }

  retryOrFail(item, errorReason);
}

// 자리를 비워 다음 파일을 먼저 받고, 잠시 뒤 대기열 맨 뒤로 다시 넣어 재시도. 횟수나 시간을 넘으면 실패로 확정
function retryOrFail(item, errorReason) {
  const downloadId = item.downloadId;
  noteFailure();
  if (item.attemptStartedAt) item.tryTime += Date.now() - item.attemptStartedAt;
  const outOfTime = item.tryTime >= RETRY_WINDOW;
  if (item.retryCount < maxRetry && !outOfTime) {
    item.retryCount++;
    item.status = 'retrying';
    item.error = errorReason;
    scheduleBatchPush(item.batchId);

    // 기존 매핑 제거 (새 downloadId로 교체 예정)
    if (downloadId !== null) downloadToItemMap.delete(downloadId);
    item.downloadId = null;
    releaseSlot(item);

    const delay = RETRY_DELAYS[Math.min(item.retryCount, RETRY_DELAYS.length) - 1];
    debugLog(`오류${downloadId !== null ? ` #${downloadId}` : ''}: ${item.filename} (${errorReason}) → 다음 파일 먼저, ${delay / 1000}초 뒤 재시도 줄에서 재시도 ${item.retryCount}/${maxRetry}`);
    setTimeout(() => requeueItem(item), delay);
    pumpQueue();
  } else {
    // 재시도 횟수 또는 시간 초과 → 실패 확정
    if (outOfTime) debugLog(`재시도 중단: ${item.filename} (${Math.round(item.tryTime / 1000)}초 동안 받지 못함)`);
    finishItem(item, 'failed', errorReason);
  }
}


// === 다운로드 상태 모니터링 ===
// download()가 downloadId를 돌려주기 전에 온 완료/중단 이벤트를 잠깐 보관 (id → { complete, reason, at })
// startDownload가 매핑을 등록한 직후 다시 처리함. 놓친 이벤트는 checkStalledDownloads가 마지막 안전장치
const earlyDeltas = new Map();
const EARLY_DELTA_TTL = 30000;

function applyDelta(id, complete, reason) {
  if (complete) handleDownloadComplete(id);
  else handleDownloadError(id, reason);
}

chrome.downloads.onChanged.addListener((delta) => {
  let complete;
  let reason = null;
  if (delta.state?.current === 'complete') {
    complete = true;
  } else if (delta.error?.current || delta.state?.current === 'interrupted') {
    // 중단 상태인데 오류 사유가 같이 오지 않는 경우도 실패로 처리
    complete = false;
    reason = delta.error?.current || 'INTERRUPTED';
  } else {
    return;
  }
  if (!downloadToItemMap.has(delta.id)) {
    // 아직 매핑 전이거나 이 확장의 다운로드가 아님 → 가장 최근 이벤트만 보관 (완료는 중단으로 덮어쓰지 않음)
    const prev = earlyDeltas.get(delta.id);
    if (!prev || !prev.complete || complete) earlyDeltas.set(delta.id, { complete, reason, at: Date.now() });
    return;
  }
  applyDelta(delta.id, complete, reason);
});


// === 멈춘 다운로드 감지 ===
// 서버가 응답을 멈추면 브라우저 다운로드가 오류 없이 "진행 중"으로 남아,
// 그 파일이 자리를 계속 차지하고 배치도 끝나지 않음. 처음부터 응답이 없으면 NO_RESPONSE_TIMEOUT,
// 받는 도중 멈추면 STALL_TIMEOUT 뒤에 취소하고 재시도.
// onChanged 이벤트를 놓쳐 이미 끝난 다운로드가 "진행 중"으로 남은 경우도 여기서 정리됨
let lastStatusLogAt = 0;
async function checkStalledDownloads() {
  const now = Date.now();
  // 오래된 선행 이벤트 정리
  for (const [id, entry] of earlyDeltas) {
    if (now - entry.at > EARLY_DELTA_TTL) earlyDeltas.delete(id);
  }
  if (downloadToItemMap.size === 0 && downloadQueue.length === 0 && retryQueue.length === 0 && startingItems.size === 0) return;
  if (now - lastStatusLogAt >= STATUS_LOG_INTERVAL) {
    lastStatusLogAt = now;
    debugLog(`상태: 진행 ${activeDownloads}개 (최대 ${maxConcurrent}, 그중 재시도 ${activeRetries}개), 대기열 ${downloadQueue.length}개, 재시도 줄 ${retryQueue.length}개, 배치 ${batchMap.size}개${now < pausedUntil ? `, ${Math.ceil((pausedUntil - now) / 1000)}초 쉬는 중` : ''}`);
  }
  // 빈자리가 있는데 대기열이 남아 있으면 다시 채움 (쉬는 시간이 끝났거나, 놓친 경우를 위한 안전장치)
  pumpQueue();

  // 브라우저가 다운로드를 시작해 주지 않는 항목 → 이번 시도를 포기 (늦게 시작되면 startDownload에서 취소)
  for (const item of Array.from(startingItems)) {
    if (now - item.attemptStartedAt <= START_TIMEOUT) continue;
    startingItems.delete(item);
    item.attempt++;
    debugLog(`시작 안 됨: ${item.filename} (${Math.round((now - item.attemptStartedAt) / 1000)}초 동안 브라우저가 다운로드를 시작하지 않음) → ${item.cancelled ? '취소' : '재시도'}`);
    if (item.cancelled) finishItem(item, 'cancelled', 'CANCELLED');
    else retryOrFail(item, 'START_TIMEOUT');
  }

  const candidates = [];
  for (const [downloadId, item] of Array.from(downloadToItemMap)) {
    if (item.status !== 'in_progress') continue;
    // 취소를 요청했는데 브라우저가 끝났다고 알려주지 않음 → 알림을 기다리지 않고 확정
    if (item.cancelled && item.cancelRequestedAt && now - item.cancelRequestedAt > CANCEL_CONFIRM_TIMEOUT) {
      debugLog(`취소 확인 없음 #${downloadId}: ${item.filename} → 취소로 처리`);
      finishItem(item, 'cancelled', 'CANCELLED');
      continue;
    }
    if (item.stalled) {
      // 멈춰서 취소했는데 브라우저가 끝났다고 알려주지 않음 → 기다리지 않고 재시도로 넘어감
      if (now - item.stalledAt > CANCEL_CONFIRM_TIMEOUT) {
        debugLog(`멈춘 다운로드 취소 확인 없음 #${downloadId}: ${item.filename} → 재시도로 넘어감`);
        handleDownloadError(downloadId, 'STALLED');
      }
      continue;
    }
    candidates.push([downloadId, item]);
  }

  // 상태 조회는 한꺼번에 보냄 (항목마다 차례로 기다리지 않음). 개별 id 조회라 끝났거나 중단된 항목도 빠짐없이 확인됨
  const infos = await Promise.all(candidates.map(([downloadId]) =>
    browser.downloads.search({ id: downloadId }).then(([info]) => ({ info }), () => null)));

  for (let i = 0; i < candidates.length; i++) {
    const [downloadId, item] = candidates[i];
    const result = infos[i];
    if (!result) continue; // 조회 실패 → 다음 검사에서 다시 확인
    // 조회하는 동안 이미 처리된 항목은 건너뜀
    if (downloadToItemMap.get(downloadId) !== item || item.status !== 'in_progress' || item.stalled) continue;
    const info = result.info;

    if (!info) {
      // 다운로드 목록에서 지워져 결과를 알 수 없음 → 오류로 보고 재시도
      debugLog(`목록에서 사라짐 #${downloadId}: ${item.filename}`);
      handleDownloadError(downloadId, 'REMOVED');
    } else if (info.state === 'complete') {
      debugLog(`완료 이벤트 누락 #${downloadId}: ${item.filename}`);
      handleDownloadComplete(downloadId);
    } else if (info.state === 'interrupted') {
      debugLog(`중단 이벤트 누락 #${downloadId}: ${item.filename}`);
      handleDownloadError(downloadId, info.error || 'INTERRUPTED');
    } else if (info.paused) {
      // 사용자가 일시정지한 다운로드는 멈춘 것으로 보지 않음 (상태 로그에는 표시)
      item.paused = true;
      item.lastProgressAt = now;
    } else if (info.bytesReceived !== item.lastBytes) {
      item.paused = false;
      item.lastBytes = info.bytesReceived;
      item.lastProgressAt = now;
    } else if (now - item.lastProgressAt > (info.bytesReceived > 0 ? STALL_TIMEOUT : NO_RESPONSE_TIMEOUT)) {
      // 아직 한 바이트도 못 받았으면 서버 무응답으로 보고 더 빨리 포기
      const reason = info.bytesReceived > 0 ? `${info.bytesReceived} bytes에서 변화 없음` : '서버 응답 없음';
      debugLog(`멈춤 감지 #${downloadId}: ${item.filename} (${Math.round((now - item.lastProgressAt) / 1000)}초 동안 ${reason}) → 취소 후 재시도`);
      item.stalled = true;
      item.stalledAt = now;
      browser.downloads.cancel(downloadId).catch((error) => {
        console.warn('Stalled download cancel failed:', error);
        item.stalled = false;
        handleDownloadError(downloadId, 'STALLED');
      });
    }
  }
}

setInterval(() => {
  checkIdleBatches();
  checkStalledDownloads();
}, STALL_CHECK_INTERVAL);


// === batch-end가 오지 않는 배치 정리 ===
// 배치에 요청이 들어온 시각 갱신 (BATCH_DISPATCH_TIMEOUT 참고)
function touchBatch(batchId) {
  const batch = batchId ? batchMap.get(batchId) : undefined;
  if (batch) batch.lastActivity = Date.now();
}

// batch-end 없이 전송이 끝난 것으로 처리. 이미 받은 요청은 그대로 받고, 모두 끝나면 checkBatchCompletion이 결과를 보냄
// (탭이 없으면 tabs.sendMessage가 실패해 OS 알림으로 대체됨)
// 파일이 하나도 등록되지 않은 배치는 "받을 파일 없음" 알림이 잘못 뜨지 않도록 알림 없이 지움
function forceBatchDispatched(batchId, reason) {
  const batch = batchMap.get(batchId);
  if (!batch || batch.dispatched) return;
  debugLog(`배치 ${batchId}: ${reason} → batch-end 없이 전송 끝으로 처리 (등록된 파일 ${batch.items.length}개)`);
  if (batch.items.length === 0) {
    cleanupBatch(batchId);
    return;
  }
  batch.dispatched = true;
  checkBatchCompletion(batchId);
}

// 탭이 닫히면 그 탭의 콘텐츠 스크립트가 보내던 배치는 batch-end가 오지 않음
chrome.tabs.onRemoved.addListener((tabId) => {
  // checkBatchCompletion → cleanupBatch가 batchMap을 지울 수 있으므로 복사본으로 순회
  for (const [batchId, batch] of Array.from(batchMap)) {
    if (batch.tabId === tabId && !batch.dispatched) forceBatchDispatched(batchId, `탭 ${tabId} 닫힘`);
  }
});

// 탭 새로고침 / 페이지 이동처럼 탭은 남아 있는데 콘텐츠 스크립트가 사라진 경우를 위한 안전장치
function checkIdleBatches() {
  if (batchMap.size === 0) return;
  const now = Date.now();
  for (const [batchId, batch] of Array.from(batchMap)) {
    if (batch.dispatched || now - batch.lastActivity < BATCH_DISPATCH_TIMEOUT) continue;
    forceBatchDispatched(batchId, `${Math.round((now - batch.lastActivity) / 1000)}초 동안 요청 없음`);
  }
}


// === 배치 완료 검사 ===
function checkBatchCompletion(batchId) {
  const batch = batchMap.get(batchId);
  if (!batch || !batch.dispatched) return;

  const items = batch.items;
  const allDone = items.every(item =>
    item.status === 'complete' || item.status === 'failed' || item.status === 'cancelled'
  );

  if (!allDone) return;

  // 결과 집계
  // 본문 텍스트 파일은 확장이 직접 만든 파일이라 거의 항상 성공하므로, 이미지 / 첨부파일이 있는 게시글에서는
  // 성공으로 세지 않음 (이미지가 전부 실패했는데 텍스트 때문에 "일부 실패"로 보이지 않도록). 실패는 그대로 셈.
  // 텍스트만 있는 게시글은 텍스트로 판단
  const hasMedia = items.some(i => !i.isText);
  const counted = hasMedia ? items.filter(i => !(i.isText && i.status === 'complete')) : items;
  const total = counted.length;
  const success = counted.filter(i => i.status === 'complete').length;
  const failed = counted.filter(i => i.status === 'failed').length;
  const cancelled = counted.filter(i => i.status === 'cancelled').length;
  const failedItems = counted
    .filter(i => i.status === 'failed')
    .map(i => ({ url: i.url, filename: i.filename, error: i.error }));
  debugLog(`배치 끝 ${batchId}: 전체 ${total}, 성공 ${success}, 실패 ${failed}, 취소 ${cancelled}`);

  // 전부 취소된 게시글은 기록하지 않음. 일부만 받았으면 "일부 실패"로 기록
  if (batch.postKey && success + failed > 0) markPost(batch.postKey, success, failed + cancelled, batch.postTitle);

  // 콘텐츠 스크립트에 결과 전송 (토스트 알림 표시용)
  if (batch.tabId) {
    chrome.tabs.sendMessage(batch.tabId, {
      type: "batch-result",
      batchId: batchId,
      total: total,
      success: success,
      failed: failed,
      cancelled: cancelled,
      failedItems: failedItems,
      notificationText: batch.notificationText
    }).catch(() => {
      // 탭이 닫혀있을 경우 OS 알림으로 대체
      showOSNotification(total, success, failed + cancelled, batch.notificationText);
    });
  } else {
    showOSNotification(total, success, failed + cancelled, batch.notificationText);
  }

  // 배치 정리 (메모리 해제)
  cleanupBatch(batchId);
}


// === OS 알림 (탭이 닫혀있을 경우 대체) ===
function showOSNotification(total, success, failed, notificationText) {
  if (typeof browser === 'undefined' || !browser.notifications) return;

  let title, stats;
  if (total === 0) {
    title = chrome.i18n.getMessage("notify_batch_empty_title");
    stats = '';
  } else if (failed === 0) {
    title = chrome.i18n.getMessage("notify_batch_complete_title");
    stats = chrome.i18n.getMessage("notify_batch_stats_success", [total.toString()]);
  } else {
    // 전부 실패했으면 "일부 실패"가 아닌 "실패" 제목 사용
    title = chrome.i18n.getMessage(success > 0 ? "notify_batch_partial_fail_title" : "notify_batch_failed_title");
    stats = chrome.i18n.getMessage("notify_batch_stats_partial", [success.toString(), total.toString(), failed.toString()]);
  }

  // 어느 게시글의 결과인지 알 수 있도록 알림 문구를 함께 표시
  browser.notifications.create({
    type: "basic",
    iconUrl: "icon_48.png",
    title: title,
    message: [notificationText, stats, failed > 0 ? chrome.i18n.getMessage("notify_server_issue_hint") : ''].filter(Boolean).join("\n")
  });
}


// === 배치 정리 ===
function cleanupBatch(batchId) {
  const batch = batchMap.get(batchId);
  // downloadToItemMap은 finishItem/retryOrFail이 항목마다 이미 지우므로 여기서 다시 돌지 않음
  // (cleanupBatch는 모든 항목이 끝난 뒤나 항목이 없는 배치에서만 불림)
  if (batch && batch.pushTimer) {
    clearTimeout(batch.pushTimer);
    batch.pushTimer = null;
  }
  batchMap.delete(batchId);
}

// === 기록 이전 (예전 형식 f: 기록 → 새 형식) ===
// 저장 경로를 만드는 매크로와 설정은 콘텐츠 스크립트에 있고 API도 사이트 주소에서만 부를 수 있으므로,
// 백그라운드는 사이트 탭(없으면 새로 연 탭)의 콘텐츠 스크립트에 이전을 맡기고 결과만 기록함
//   1. 설정 페이지 → migration-start → 사이트 탭을 찾거나 열어 { message: 'migrateRecords' } 전송
//   2. 콘텐츠 스크립트 → migration-begin → 게시글 키 목록 (p: 기록 전부, 정렬. 커서 뒤부터 처리)
//   3. 게시글마다 → migration-files { postKey, files: [{ path, recordKey }], notFound, failedBefore }
//      저장 경로가 예전 형식 기록(legacyDownloadedFiles)이나 브라우저 다운로드 목록(완료, 파일이 남아 있음)과 같으면 새 형식 키를 씀
//   4. → migration-end { completed, error } → 끝까지 마쳤으면 일치한 예전 형식 키를 지움
//      (일치하지 않은 예전 키는 그대로 두어 건너뛰기에 계속 씀. p: 기록이 없는 게시글의 예전 키도 마찬가지)
// 진행 상황은 storage의 MIGRATION_STATUS_KEY / MIGRATION_CURSOR_KEY(shared.js. 설정 페이지가 읽음)와
// 탭으로 보내는 migration-progress / migration-result로 알림
const MIGRATION_SITE_PATTERNS = ['https://kemono.cr/*', 'https://pawchive.st/*', 'https://pawchive.pw/*'];
const MIGRATION_START_URL = 'https://kemono.cr/';
const MIGRATION_TAB_LOAD_TIMEOUT = 60000; // 새로 연 탭이 이 시간 안에 다 불러와지지 않으면 포기
const MIGRATION_SEND_RETRY = 5; // 새로 연 탭의 콘텐츠 스크립트가 준비될 때까지 다시 보내는 횟수
const MIGRATION_SEND_RETRY_WAIT = 1000;
const MIGRATION_STATUS_SAVE_INTERVAL = 2000; // 진행 상황을 storage에 저장하는 최소 간격 (ms)
// 진행 중인 이전. 없으면 null
//   { tabId, status, cursor, chain: 게시글을 차례로 처리하는 Promise, downloadIndex: Promise<Map | null>, saveTimer }
let migration = null;
let migrationStarting = false; // 탭을 찾거나 여는 중
// 이전에서 일치한 예전 형식 키. 다른 게시글도 같은 저장 경로를 쓸 수 있으므로 끝까지 마친 뒤에 한꺼번에 지움
// (취소 / 멈춤 뒤 이어서 할 때를 위해 실행 사이에도 남김. 브라우저를 다시 켜면 비워지고 그 키는 지워지지 않고 남음)
const migrationMatchedLegacy = new Set();

function newMigrationStatus(state) {
  return { state: state, processed: 0, total: 0, matched: 0, converted: 0, removedLegacy: 0, notFound: 0, failedPosts: 0, time: Date.now() };
}

// 상태(와 커서)를 바로 저장. cursor가 없으면 커서를 지움 (끝까지 마쳤거나 시작 전)
async function writeMigrationStatus(status, cursor = null) {
  const data = { [MIGRATION_STATUS_KEY]: Object.assign({}, status, { time: Date.now() }) };
  if (cursor) data[MIGRATION_CURSOR_KEY] = cursor;
  await browser.storage.local.set(data);
  if (!cursor) await browser.storage.local.remove(MIGRATION_CURSOR_KEY);
}

// 진행 중 상태는 MIGRATION_STATUS_SAVE_INTERVAL마다 한 번만 저장
function saveMigrationStatusSoon(run) {
  if (run.saveTimer) return;
  run.saveTimer = setTimeout(() => {
    run.saveTimer = null;
    if (migration !== run) return;
    writeMigrationStatus(run.status, run.cursor).catch((error) => console.warn('migration status save failed', error));
  }, MIGRATION_STATUS_SAVE_INTERVAL);
}

// 진행 중인 이전을 멈춤 (탭이 닫힘 / 응답 없음). 커서는 남겨 다음에 이어서 함
function stopMigration(run, state) {
  if (migration !== run) return;
  migration = null;
  if (run.saveTimer) clearTimeout(run.saveTimer);
  run.status.state = state;
  writeMigrationStatus(run.status, run.cursor).catch(() => { });
}

// 브라우저 다운로드 목록 색인: 파일 이름(소문자) → 그 이름으로 완료되고 파일이 남아 있는 다운로드의 downloadedKey 목록
// DownloadItem.filename은 다운로드 폴더를 포함한 전체 경로이므로 끝부분이 저장 경로와 같은지 비교함 (matchesDownloadList)
// (예전 "history" 건너뛰기 방식과 같은 비교. 예전 history 방식 사용자의 기록도 이것으로 새 형식으로 옮겨짐)
async function buildDownloadListIndex() {
  try {
    const results = await browser.downloads.search({ state: 'complete' });
    const map = new Map();
    for (const d of results) {
      if (d.exists === false || !d.filename) continue;
      const key = downloadedKey(d.filename);
      const baseName = keyBaseName(key);
      const list = map.get(baseName);
      if (list) list.push(key);
      else map.set(baseName, [key]);
    }
    debugLog(`기록 이전: 다운로드 목록 ${results.length}개 중 ${Array.from(map.values()).reduce((n, list) => n + list.length, 0)}개 사용`);
    return map;
  } catch (error) {
    // 목록을 못 읽으면 예전 형식 기록만으로 이전
    console.warn('Download list search failed:', error);
    return null;
  }
}

function keyBaseName(key) {
  return key.substring(key.lastIndexOf('/') + 1);
}

function matchesDownloadList(index, key) {
  if (!index) return false;
  const candidates = index.get(keyBaseName(key));
  return !!candidates && candidates.some((full) => full === key || full.endsWith('/' + key));
}

// 탭이 다 불러와질 때까지 기다림 (이미 다 불러왔으면 바로)
function waitForTabComplete(tabId) {
  return new Promise((resolve, reject) => {
    let timer = null;
    const finish = (ok) => {
      browser.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      if (ok) resolve();
      else reject(new Error('tab load timeout'));
    };
    const onUpdated = (id, changeInfo) => {
      if (id === tabId && changeInfo.status === 'complete') finish(true);
    };
    browser.tabs.onUpdated.addListener(onUpdated);
    timer = setTimeout(() => finish(false), MIGRATION_TAB_LOAD_TIMEOUT);
    browser.tabs.get(tabId).then((tab) => { if (tab.status === 'complete') finish(true); }, () => finish(false));
  });
}

// 콘텐츠 스크립트에 이전 시작을 알림. 받았다고 답하면(sendResponse) true
async function sendMigrationTrigger(tabId, tries) {
  for (let i = 0; i < tries; i++) {
    try {
      const response = await browser.tabs.sendMessage(tabId, { message: 'migrateRecords' });
      if (response && response.ok) return true;
    } catch (error) {
      // 콘텐츠 스크립트가 아직 없음 (탭을 막 열었거나, 확장을 설치하기 전에 열린 탭)
    }
    if (i + 1 < tries) await new Promise((resolve) => setTimeout(resolve, MIGRATION_SEND_RETRY_WAIT));
  }
  return false;
}

async function startMigration() {
  if (migration || migrationStarting) return; // 이미 진행 중
  if (creatorStats.size === 0) {
    // 게시글 기록(p:)이 없으면 이전할 게시글이 없음
    await writeMigrationStatus(Object.assign(newMigrationStatus('error'), { error: 'noPosts' })).catch(() => { });
    return;
  }
  migrationStarting = true;
  try {
    const tabs = await browser.tabs.query({ url: MIGRATION_SITE_PATTERNS });
    for (const tab of tabs) {
      if (await sendMigrationTrigger(tab.id, 1)) return;
    }
    const tab = await browser.tabs.create({ url: MIGRATION_START_URL, active: false });
    await waitForTabComplete(tab.id);
    if (await sendMigrationTrigger(tab.id, MIGRATION_SEND_RETRY)) return;
    throw new Error('content script did not answer');
  } catch (error) {
    console.error('migration start failed', error);
    await writeMigrationStatus(Object.assign(newMigrationStatus('error'), { error: 'noTab' })).catch(() => { });
  } finally {
    migrationStarting = false;
  }
}

async function cancelMigration() {
  const run = migration;
  if (run) {
    try {
      await browser.tabs.sendMessage(run.tabId, { message: 'migrateRecords', cancel: true });
    } catch (error) {
      stopMigration(run, 'paused'); // 탭의 콘텐츠 스크립트가 없음 (새로고침 / 이동)
    }
    return;
  }
  // 진행 중인 이전이 없는데 "진행 중"으로 남은 상태 → 멈춤으로 고침
  const data = await browser.storage.local.get(MIGRATION_STATUS_KEY);
  const status = data[MIGRATION_STATUS_KEY];
  if (status && status.state === 'running') {
    await browser.storage.local.set({ [MIGRATION_STATUS_KEY]: Object.assign({}, status, { state: 'paused', time: Date.now() }) });
  }
}

// request: { cursor, previous } (콘텐츠 스크립트가 storage에서 읽은 커서와 지난 상태. 이어서 할 때 개수를 이어 셈)
function beginMigration(tabId, request) {
  if (tabId === undefined) return { error: 'noTab' };
  if (migration && migration.tabId !== tabId) return { busy: true };
  const postKeys = [];
  for (const stats of creatorStats.values()) {
    for (const postKey of stats.posts.keys()) postKeys.push(postKey);
  }
  postKeys.sort();
  const cursor = typeof request.cursor === 'string' && request.cursor ? request.cursor : null;
  const status = newMigrationStatus('running');
  status.total = postKeys.length;
  if (cursor) {
    status.processed = postKeys.filter((postKey) => postKey <= cursor).length;
    const prev = request.previous && typeof request.previous === 'object' ? request.previous : {};
    for (const field of ['matched', 'converted', 'notFound', 'failedPosts']) status[field] = Math.max(0, Number(prev[field]) || 0);
  }
  if (migration && migration.saveTimer) clearTimeout(migration.saveTimer);
  migration = {
    tabId: tabId,
    status: status,
    cursor: cursor,
    chain: Promise.resolve(),
    downloadIndex: buildDownloadListIndex(),
    saveTimer: null,
  };
  debugLog(`기록 이전 시작: 게시글 ${postKeys.length}개 (이미 처리 ${status.processed}개), 예전 형식 기록 ${legacyDownloadedFiles.size}개`);
  writeMigrationStatus(status, cursor).catch(() => { });
  return { postKeys: postKeys, processed: status.processed, matched: status.matched };
}

function queueMigrationFiles(tabId, request) {
  const run = migration;
  if (!run || run.tabId !== tabId || typeof request.postKey !== 'string') return;
  // 게시글은 받은 순서대로 처리 (색인을 만드는 동안 온 게시글도 순서를 지킴)
  run.chain = run.chain
    .then(() => applyMigrationFiles(run, request))
    .catch((error) => console.error('migration files failed', error));
}

async function applyMigrationFiles(run, request) {
  const index = await run.downloadIndex;
  const status = run.status;
  const postKey = request.postKey;
  let matched = 0;
  let converted = 0;
  for (const file of Array.isArray(request.files) ? request.files : []) {
    if (!file || typeof file.path !== 'string') continue;
    const recordKey = isFileRecordKey(file.recordKey) && file.recordKey.startsWith(postKey + '/') ? file.recordKey : null;
    if (!recordKey) continue;
    const legacyKey = downloadedKey(file.path);
    const inLegacy = legacyDownloadedFiles.has(legacyKey);
    if (!inLegacy && !matchesDownloadList(index, legacyKey)) continue;
    matched++;
    if (inLegacy) migrationMatchedLegacy.add(legacyKey);
    if (!downloadedFiles.has(recordKey)) {
      downloadedFiles.add(recordKey);
      writeRecord(FILE_RECORD_PREFIX + recordKey, 1);
      converted++;
    }
  }
  status.processed++;
  status.matched += matched;
  status.converted += converted;
  if (request.notFound === true) status.notFound++;
  status.failedPosts += Math.max(0, Number(request.failedBefore) || 0);
  if (!run.cursor || postKey > run.cursor) run.cursor = postKey;
  if (migration !== run) return;
  saveMigrationStatusSoon(run);
  browser.tabs.sendMessage(run.tabId, {
    type: 'migration-progress',
    processed: status.processed,
    total: status.total,
    matched: status.matched,
    converted: status.converted,
  }).catch(() => { });
}

// request: { completed: 끝까지 마침, error: 멈춘 이유 (서버 오류가 이어짐 등), failedBefore }. completed / error가 모두 없으면 사용자가 취소함
function endMigration(tabId, request) {
  const run = migration;
  if (!run || run.tabId !== tabId) return;
  run.chain = run.chain.then(async () => {
    if (migration !== run) return;
    migration = null;
    if (run.saveTimer) clearTimeout(run.saveTimer);
    const status = run.status;
    status.failedPosts += Math.max(0, Number(request.failedBefore) || 0); // 마지막 게시글 뒤에 실패한 게시글
    if (request.completed === true) {
      // 일치한 예전 형식 키는 새 형식 키로 바뀌었으므로 지움 (저장은 다른 기록과 함께 모아서)
      let removed = 0;
      for (const legacyKey of migrationMatchedLegacy) {
        if (!legacyDownloadedFiles.has(legacyKey)) continue;
        legacyDownloadedFiles.delete(legacyKey);
        removeRecord(FILE_RECORD_PREFIX + legacyKey);
        removed++;
      }
      migrationMatchedLegacy.clear();
      status.removedLegacy = removed;
      status.state = 'done';
      run.cursor = null;
    } else {
      status.state = request.error ? 'paused' : 'cancelled';
      if (request.error) status.error = String(request.error).substring(0, 200);
    }
    debugLog(`기록 이전 ${status.state}: 게시글 ${status.processed}/${status.total}, 일치 ${status.matched}, 새로 씀 ${status.converted}, 지운 예전 기록 ${status.removedLegacy}`);
    await writeMigrationStatus(status, run.cursor).catch(() => { });
    browser.tabs.sendMessage(tabId, Object.assign({ type: 'migration-result' }, status)).catch(() => { });
  }).catch((error) => console.error('migration end failed', error));
}

// 이전을 맡은 탭이 닫히면 멈춤 (다음에 시작하면 커서부터 이어서 함)
chrome.tabs.onRemoved.addListener((tabId) => {
  if (migration && migration.tabId === tabId) stopMigration(migration, 'paused');
});