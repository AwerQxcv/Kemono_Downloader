// === 게시글 API ===
// kemono / pawchive 모두 /api/v1/{service}/user/{user}/post/{id} 구조를 사용.
// HTML 파싱 대신 이 API로 게시글 정보(post)를 받아오고, 아래 매크로/다운로드 함수들은 설정(settings)과 post를 인자로 받아 사용함.
// 전역 변수에 두지 않으므로 작가 일괄 다운로드 중에도 게시글 하나를 따로 받을 수 있음.
// 작가 페이지에서는 게시글마다 post를 받아 같은 다운로드 과정을 반복하고, 다음 게시글 정보는 하나 미리 받아 둠 (downloadCreator 참고).

// 이미지(본문 이미지)로 취급할 확장자. 사이트 프론트엔드도 확장자로 이미지/첨부파일을 나눔
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.jpe', '.jfif', '.png', '.gif', '.webp', '.avif', '.bmp']);

// 서비스 ID → 사이트에 표시되는 플랫폼 이름 ($PlatformName$ 매크로가 기존 HTML 파싱 결과와 같도록)
const PLATFORM_NAMES = {
  patreon: 'Patreon',
  fanbox: 'Pixiv Fanbox',
  fantia: 'Fantia',
  gumroad: 'Gumroad',
  subscribestar: 'SubscribeStar',
  dlsite: 'DLsite',
  discord: 'Discord',
  boosty: 'Boosty',
  afdian: 'Afdian',
  onlyfans: 'OnlyFans',
  fansly: 'Fansly',
  candfans: 'CandFans',
};

const CREATOR_PAGE_SIZE = 50; // 작가 게시글 목록 API는 o(offset)를 50 단위로 받음
const RATE_LIMIT_RETRY = 5; // 429(요청 너무 많음)일 때 재시도 횟수
const RATE_LIMIT_WAIT = 5000; // 429일 때 기본 대기 시간 (ms). 재시도할수록 늘어남
const RATE_LIMIT_MAX_WAIT = 60000; // 429일 때 한 번에 기다리는 최대 시간 (Retry-After가 너무 길어도 이만큼만)
// 정보를 불러오지 못한 게시글은 건너뛰고 다음 게시글을 먼저 받은 뒤, 목록 끝에서 이 횟수만큼 다시 시도
const CREATOR_POST_RETRY = 2;
const CREATOR_POST_RETRY_WAIT = 10000; // 실패한 게시글은 실패 후 최소 이만큼 지나서 다시 시도 (서버가 잠깐 응답하지 않는 경우)
const CREATOR_QUEUE_LIMIT = 10; // 백그라운드 대기열에 이만큼 쌓여 있으면 줄어들 때까지 다음 게시글을 미룸
const API_TIMEOUT = 30000; // API가 이 시간 안에 응답하지 않으면 실패 처리 (게시글 하나 때문에 일괄 다운로드가 멈추지 않도록)

// 콘솔 디버그 로그 (문제 확인용). 끄려면 false
const DEBUG_LOG = false;
function debugLog(...args) {
  if (DEBUG_LOG) console.log('[KD]', ...args);
}

class PostNotFoundError extends Error { }
class CancelledError extends Error { }

// signal이 취소되면 기다리지 않고 CancelledError로 끝냄
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal && signal.aborted) return reject(new CancelledError());
  const timer = setTimeout(resolve, ms);
  if (signal) {
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(new CancelledError());
    }, { once: true });
  }
});

// 응답 본문까지 API_TIMEOUT 안에 받지 못하면 실패. signal이 취소되면 바로 CancelledError
async function fetchWithTimeout(url, options, signal) {
  if (signal && signal.aborted) throw new CancelledError();
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, API_TIMEOUT);
  const onAbort = () => controller.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  try {
    const response = await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    const text = await response.text();
    return { ok: response.ok, status: response.status, headers: response.headers, text: text };
  } catch (error) {
    if (signal && signal.aborted) throw new CancelledError();
    if (timedOut) throw new Error(`API timeout (${API_TIMEOUT / 1000}s): ${url}`);
    throw error;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

// kemono API는 Accept: text/css 가 아니면 403을 주는 경우가 있어 먼저 text/css로 시도하고, 실패하면 일반 Accept로 재시도
// 마지막으로 성공한 Accept를 기억해 두고 다음 요청부터 그것을 먼저 시도 (매번 실패하는 요청을 한 번 더 보내지 않도록)
const API_ACCEPTS = ['text/css', '*/*'];
let preferredAccept = API_ACCEPTS[0];

async function apiGet(path, signal) {
  let response;
  for (let attempt = 0; ; attempt++) {
    const accepts = [preferredAccept, ...API_ACCEPTS.filter((accept) => accept !== preferredAccept)];
    for (const accept of accepts) {
      response = await fetchWithTimeout(location.origin + '/api/v1' + path, { headers: { 'Accept': accept }, credentials: 'include' }, signal);
      if (response.ok) {
        preferredAccept = accept;
        break;
      }
      if (response.status === 404 || response.status === 429) break;
    }
    if (response.status !== 429 || attempt >= RATE_LIMIT_RETRY) break;
    // 429면 Retry-After(초)만큼, 없으면 점점 길게 쉬었다가 다시 요청
    const retryAfter = parseInt(response.headers.get('Retry-After'));
    const wait = Math.min(isNaN(retryAfter) ? RATE_LIMIT_WAIT * (attempt + 1) : retryAfter * 1000, RATE_LIMIT_MAX_WAIT);
    debugLog(`API 429 (요청 제한) ${path}: ${wait / 1000}초 뒤 다시 시도 (${attempt + 1}/${RATE_LIMIT_RETRY})`);
    await sleep(wait, signal);
  }
  if (response.status === 404) throw new PostNotFoundError(path);
  if (!response.ok) {
    const error = new Error(`API ${path} : HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }
  return JSON.parse(response.text); // Content-Type이 text/css로 올 수 있어 response.json() 대신 직접 파싱
}

// 현재 주소에서 서비스 / 유저 ID / 게시글 ID 추출. 작가 페이지면 pageID는 null
function parsePagePath() {
  const match = location.pathname.match(/^\/([^/]+)\/user\/([^/]+)(?:\/post\/([a-zA-Z0-9-]+))?\/?$/);
  if (!match) return null;
  return { service: match[1], userID: match[2], pageID: match[3] || null };
}

// settings: main()에서 만든 설정 (classifyFiles가 cbSkipKemonoOrigin / cbSkipPreviewOnly를 씀)
// 반환값이 아래 함수들이 받는 post (게시글 하나의 정보)
async function fetchPostData(service, userID, pageID, signal, settings) {
  // 게시글 API와 프로필 API(유저 이름)는 서로 상관없으므로 동시에 요청 (캐시에 있으면 프로필은 요청하지 않음)
  const [data, userName] = await Promise.all([
    apiGet(`/${service}/user/${userID}/post/${pageID}`, signal),
    fetchUserName(service, userID, signal),
  ]);
  // 평평한 게시글 JSON과 { post, attachments, previews, videos } 형태 둘 다 지원
  const post = data && data.post ? data.post : data;
  if (!post || !post.id) throw new PostNotFoundError(pageID);

  const { images, attachments, kemonoSkipped, previewSkipped } = classifyFiles(post, settings);

  return {
    service: service,
    userID: userID,
    pageID: pageID,
    userName: userName,
    title: decodeHtmlEntities(post.title || ''),
    content: post.content || '',
    published: post.published || post.added || '',
    images: images,
    attachments: attachments,
    kemonoSkipped: kemonoSkipped,
    previewSkipped: previewSkipped,
  };
}

// 유저 이름은 게시글 API에 없으므로 프로필 API에서 가져옴. 실패하면 페이지에서 읽고, 그것도 안 되면 유저 ID 사용
// 작가 일괄 다운로드 때 게시글마다 다시 요청하지 않도록 저장해 둠
// "service/userID" → loadUserName의 Promise. 요청 중인 Promise도 넣어 두어 동시에 부른 쪽이 같은 요청을 함께 기다림
// 프로필 API에서 이름을 받은 경우만 계속 남김. 대신 쓴 이름(페이지 / 유저 ID)이나 실패·취소는 끝나면 지워서 다음 게시글에서 다시 요청
const userNameCache = new Map();

async function fetchUserName(service, userID, signal) {
  const key = `${service}/${userID}`;
  for (;;) {
    if (signal && signal.aborted) throw new CancelledError();
    let pending = userNameCache.get(key);
    if (!pending) {
      pending = loadUserName(service, userID, signal);
      userNameCache.set(key, pending);
      const forget = () => {
        if (userNameCache.get(key) === pending) userNameCache.delete(key);
      };
      pending.then((result) => { if (!result.fromProfile) forget(); }, forget);
    }
    try {
      return (await pending).name;
    } catch (error) {
      // 함께 기다리던 다른 호출(다른 signal)이 취소된 것이면 이쪽은 다시 요청
      if (error instanceof CancelledError && !(signal && signal.aborted)) continue;
      throw error;
    }
  }
}

// { name, fromProfile } 반환. 취소(CancelledError)는 대신 쓸 이름으로 넘어가지 않고 그대로 던짐 (게시글 API 취소와 같게)
async function loadUserName(service, userID, signal) {
  try {
    const profile = await apiGet(`/${service}/user/${userID}/profile`, signal);
    if (profile && profile.name) return { name: decodeHtmlEntities(profile.name), fromProfile: true };
  } catch (error) {
    if (error instanceof CancelledError) throw error;
    console.warn('fetchUserName: profile API failed', error);
  }
  const link = document.querySelector('a.post__user-name, .user-header__profile span[itemprop="name"]');
  return { name: link ? link.textContent : userID, fromProfile: false };
}

// 마지막 페이지 다음을 요청하면 빈 목록 대신 404/400을 주는 사이트가 있음 → 목록 끝으로 볼 오류인지
function isPastEndError(error) {
  return error instanceof PostNotFoundError || (error && error.status === 400);
}

// 목록 API 응답에서 게시글 배열을 꺼냄. 배열 그대로 오거나 { posts: [...] } 형태로 옴. 그 밖에는 null
function readCreatorPostList(data) {
  return Array.isArray(data) ? data : (data && Array.isArray(data.posts) ? data.posts : null);
}

// 후보 경로 중 첫 페이지(o=0) 목록을 돌려주는 경로가 있는지 확인
async function hasCreatorListPath(candidates) {
  for (const path of candidates) {
    try {
      if (readCreatorPostList(await apiGet(`${path}?o=0`))) return true;
    } catch (error) {
      console.warn(`fetchCreatorPosts: ${path} failed`, error);
    }
  }
  return false;
}

// 작가의 게시글 { id, title }을 최신순으로 모음
// pages가 없으면(null/undefined) 모든 페이지: o를 50씩 올리며 빈 목록이 올 때까지 요청
// pages가 오름차순 페이지 번호 배열이면 그 페이지의 o((p-1)*50)만 요청. 목록 끝을 만나면 뒤 페이지도 없으므로 중단
// 목록 경로는 사이트마다 /user/{id}/posts 또는 /user/{id} 이므로 첫 요청에서 되는 쪽을 골라 계속 사용
async function fetchCreatorPosts(service, userID, pages) {
  const candidates = [`/${service}/user/${userID}/posts`, `/${service}/user/${userID}`];
  const offsets = pages ? pages.map((pageNumber) => (pageNumber - 1) * CREATOR_PAGE_SIZE) : null;
  const list = [];
  const seenIDs = new Set();
  let listPath = null;

  for (let index = 0; ; index++) {
    const offset = offsets ? offsets[index] : index * CREATOR_PAGE_SIZE;
    if (offset === undefined) break; // 선택한 페이지를 모두 요청함
    let posts = null;
    let allPastEnd = true; // 후보 경로가 모두 404/400으로만 실패했는지
    for (const path of listPath ? [listPath] : candidates) {
      try {
        posts = readCreatorPostList(await apiGet(`${path}?o=${offset}`));
        if (!posts) allPastEnd = false;
      } catch (error) {
        // 목록 끝 다음 페이지 → 지금까지 모은 것으로 끝
        if (listPath && isPastEndError(error)) return list;
        if (listPath) throw error; // 이미 되던 경로가 도중에 다른 이유로 실패하면 중단
        if (!isPastEndError(error)) allPastEnd = false;
        console.warn(`fetchCreatorPosts: ${path} failed`, error);
      }
      if (posts) {
        listPath = path;
        break;
      }
    }
    if (!posts) {
      // 선택한 첫 페이지가 이미 목록 끝 뒤라 404/400만 받은 경우: 첫 페이지로 목록 경로가 맞는지 확인하고, 맞으면 받을 게시글이 없는 것
      if (offsets && offset > 0 && allPastEnd && await hasCreatorListPath(candidates)) return list;
      throw new Error('creator post list API not available');
    }

    let added = 0;
    for (const post of posts) {
      if (!post || !post.id || seenIDs.has(String(post.id))) continue;
      seenIDs.add(String(post.id));
      list.push({ id: String(post.id), title: decodeHtmlEntities(post.title || '') });
      added++;
    }
    // 한 페이지(50개)보다 적게 왔으면 마지막 페이지. 새 게시글이 하나도 없어도(같은 페이지 반복 방지) 끝
    if (posts.length < CREATOR_PAGE_SIZE || added === 0) break;
  }
  return list;
}

// 작가 페이지 선택 입력 해석. 한 번에 받을 수 있는 페이지 수 상한
const MAX_SELECTED_PAGES = 1000;

// "2, 4, 7-9" → [2, 4, 7, 8, 9] (오름차순, 중복 제거)
// 비었거나 공백뿐이면 null(모든 페이지), 잘못된 입력(숫자가 아닌 것, 0, 음수, 상한 초과)이면 undefined
// 전각 숫자·쉼표·하이픈은 NFKC로 반각으로 바꿔서 받음. 구분자: 쉼표, 공백, 、 / 범위: a-b, a~b (a > b면 뒤집음)
function parsePageSelection(text) {
  const normalized = String(text == null ? '' : text).normalize('NFKC').trim();
  if (!normalized) return null;
  const tokens = normalized
    .replace(/\s*[-~\u2013\u301C]\s*/g, '-') // "1 - 5", "1~5", "1〜5" → "1-5"
    .split(/[\s,、]+/)
    .filter((token) => token);
  if (tokens.length === 0) return undefined;

  const maxPage = Math.floor(Number.MAX_SAFE_INTEGER / CREATOR_PAGE_SIZE); // offset 계산이 정확한 범위
  const selected = new Set();
  for (const token of tokens) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(token);
    if (!match) return undefined;
    let first = Number(match[1]);
    let last = match[2] === undefined ? first : Number(match[2]);
    if (first > last) [first, last] = [last, first];
    if (first < 1 || last > maxPage) return undefined;
    // 범위를 펼치기 전에 상한부터 확인 (1-999999999 같은 입력으로 멈추지 않게)
    if (last - first + 1 > MAX_SELECTED_PAGES) return undefined;
    for (let pageNumber = first; pageNumber <= last; pageNumber++) {
      selected.add(pageNumber);
      if (selected.size > MAX_SELECTED_PAGES) return undefined;
    }
  }
  return [...selected].sort((a, b) => a - b);
}

// [1, 2, 3, 5, 7, 8] → "1-3, 5, 7-8"
function formatPageSelection(pages) {
  const parts = [];
  for (let i = 0; i < pages.length; i++) {
    const first = pages[i];
    while (i + 1 < pages.length && pages[i + 1] === pages[i] + 1) i++;
    parts.push(first === pages[i] ? String(first) : `${first}-${pages[i]}`);
  }
  return parts.join(', ');
}

// 받을 페이지를 물음. 지금 보고 있는 페이지 번호를 안내하고, 잘못 입력하면 다시 물음
// 반환: 취소하면 null, 아니면 { pages } (pages가 null이면 모든 페이지)
function askCreatorPages() {
  const offset = parseInt(new URLSearchParams(location.search).get('o'), 10) || 0;
  const current = Math.floor(Math.max(offset, 0) / CREATOR_PAGE_SIZE) + 1;
  const message = chrome.i18n.getMessage('prompt_creator_pages', [current.toString()]);
  let invalid = false;
  for (;;) {
    const input = prompt(
      (invalid ? chrome.i18n.getMessage('prompt_creator_pages_invalid', [MAX_SELECTED_PAGES.toString()]) + '\n\n' : '') + message,
      '' // 비워 둔 채 Enter → 예전처럼 모든 페이지
    );
    if (input === null) return null;
    const pages = parsePageSelection(input);
    if (pages !== undefined) return { pages };
    invalid = true;
  }
}

// 제외 단어 규칙(parseExcludeKeywords / isExcludedTitle)은 설정 페이지의 새 게시글 확인과 함께 쓰므로 shared.js에 있음

// file + attachments를 확장자로 이미지 / 첨부파일로 분류
// file(썸네일)이 attachments에 같은 path로 또 들어있는 경우가 있어 그때는 file을 제외 (사이트 화면과 동일)
// 그 밖의 중복은 기존처럼 cbRemoveDupByUrl 설정에 따라 collectContent에서 처리
// post: API 응답의 게시글 JSON, settings: main()에서 만든 설정
function classifyFiles(post, settings) {
  const attachmentList = (Array.isArray(post.attachments) ? post.attachments : []).filter((file) => file && file.path);
  const files = [...attachmentList];
  if (post.file && post.file.path && !attachmentList.some((file) => file.path === post.file.path)) {
    files.unshift(post.file);
  }

  const images = [];
  const attachments = [];
  let kemonoSkipped = 0; // 받지 않고 건너뛴 kemono 파일 수 (모두 이미지가 아니므로 첨부파일)
  const previewSkipped = { images: 0, attachments: 0 }; // cbSkipPreviewOnly 때문에 썸네일로도 받지 않고 건너뛴 파일 수 (다운로드 옵션별로 셈)
  for (const file of files) {
    const name = decodeHtmlEntities(file.name || '');
    // 원본을 받을 수 없는 파일은 임시 주소(temp_url)가 없으면 썸네일 주소로 받음
    //   preview_only: 사이트에 원본이 없고 미리보기(썸네일)만 있는 파일
    //   origin이 kemono인 이미지: kemono에서 가져온 파일. 원본이 kemono 파일 서버에 있어 그쪽이 닫히면 거의 항상 실패함
    // origin이 kemono인데 이미지가 아닌 파일은 썸네일도 없고 원본도 실패만 반복하므로 아예 받지 않음
    const isImage = IMAGE_EXTENSIONS.has(getExtension(name || file.path));
    const tempUrl = getTempUrl(file);
    if (!isImage && !tempUrl && isKemonoOrigin(post, file, settings)) {
      kemonoSkipped++;
      continue;
    }
    // 썸네일로 받는 이유. 'missing'(원본 없음) / 'kemono'(kemono에서 가져옴) / false(원본으로 받음)
    const previewOnly = tempUrl ? false
      : file.preview_only === true ? 'missing'
      : isImage && isKemonoOrigin(post, file, settings) ? 'kemono'
      : false;
    // 썸네일로 받는 대신 건너뛰는 설정이면 목록에 넣지 않고 개수만 셈
    if (previewOnly && settings.cbSkipPreviewOnly === true) {
      previewSkipped[isImage ? 'images' : 'attachments']++;
      continue;
    }
    const entry = {
      url: getFileServer(file) + '/data' + file.path,
      downloadUrl: tempUrl || (previewOnly ? getThumbnailUrl(file) : null), // 있으면 url 대신 이 주소로 다운로드
      name: name,
      previewOnly: previewOnly,
    };
    (isImage ? images : attachments).push(entry);
  }
  return { images, attachments, kemonoSkipped, previewSkipped };
}

// 원본으로 받지 않을 kemono 파일인지 (파일에 origin이 없으면 게시글의 origin을 따름). kemono 사이트 자체에서는 해당 없음
// kemono 파일 서버가 닫혀 있어서 설정(cbSkipKemonoOrigin, 기본 켜짐)이 켜져 있으면 이미지는 썸네일로 받고 나머지는 건너뜀
function isKemonoOrigin(post, file, settings) {
  if (settings.cbSkipKemonoOrigin === false || location.hostname.startsWith('kemono.')) return false;
  return (file.origin || post.origin) === 'kemono';
}

// 파일이 저장된 서버 주소. API 응답의 server(전체 주소)나 node(서버 번호, 2면 n2.도메인)를 사용
// 둘 다 없으면 pawchive는 file.도메인, kemono는 사이트 주소(/data가 파일 서버로 넘겨줌)
function getFileServer(file) {
  if (file.server) return file.server.replace(/\/+$/, '');
  if (file.node) return `https://n${file.node}.${location.hostname}`;
  return location.hostname.startsWith('pawchive.') ? `https://file.${location.hostname}` : location.origin;
}

// 미리보기(썸네일) 이미지 주소. 예: https://img.pawchive.pw/thumbnail/data/78/b5/78b5....jpg
function getThumbnailUrl(file) {
  return `https://img.${location.hostname}/thumbnail/data${file.path}`;
}

// 일부 게시글(preview_only 등)은 /data 경로 대신 서명된 임시 주소(temp_url)로만 받을 수 있음
// 만료(temp_expires)되지 않았으면 그 주소를 그대로 사용 (서명이 깨지지 않도록 ?f= 를 붙이지 않음)
function getTempUrl(file) {
  if (!file.temp_url) return null;
  const expires = Date.parse(file.temp_expires);
  if (!isNaN(expires) && expires <= Date.now()) return null;
  return decodeHtmlEntities(file.temp_url);
}

function getExtension(fileName) {
  const dotIdx = fileName.lastIndexOf('.');
  return dotIdx > 0 ? fileName.substring(dotIdx).toLowerCase() : '';
}

// API의 title / name / content에는 &amp; 같은 HTML 엔티티가 그대로 들어있어 디코딩이 필요
// DOMParser가 글자를 바꿀 수 있는 경우만 DOMParser를 씀 (대부분의 파일명 / 제목은 그대로 돌려줌)
//   & (엔티티), < (태그·주석은 지워짐), NUL (버려짐), CR (LF로 바뀜), 맨 앞의 공백 (버려짐), 맨 앞의 BOM, 짝이 없는 서로게이트
// <textarea>로 디코딩하면 태그를 지우지 않아 결과가 달라지므로 DOMParser는 그대로 둠
const DECODE_NEEDS_PARSER = /[&<\0\r]|^[\t\n\f \uFEFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function decodeHtmlEntities(text) {
  if (!text) return '';
  if (typeof text === 'string' && !DECODE_NEEDS_PARSER.test(text)) return text;
  return new DOMParser().parseFromString(text, 'text/html').documentElement.textContent;
}

// 본문 HTML → 텍스트. 분리된 문서에서는 innerText가 줄바꿈을 만들지 않아 직접 처리
function htmlToText(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  doc.querySelectorAll('p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr').forEach((el) => el.append('\n'));
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
}

// Functions for general macros
// 아래 getX 함수들은 모두 fetchPostData가 돌려준 post 하나만 보고 값을 만듦
function getPlatformName(post) {
  const service = post.service;
  return sanitizeText(PLATFORM_NAMES[service] || service);
}

function getUserName(post) {
  return sanitizeText(post.userName);
}

function getUserID(post) {
  return post.userID;
}

function getPageID(post) {
  return post.pageID;
}

function getTitle(post) {
  let title = sanitizeText(post.title);
  if (title.length > 100) {
    title = title.slice(0, 100) + "(···)";
  }
  return title;
}

function getImagesCount(post) {
  return post.images.length;
}

function getAttachmentsCount(post) {
  return post.attachments.length;
}

// 파일명에 쓸 수 없는 글자 → 전각 글자. '.'은 includeDot일 때만 바꿈 (매번 만들지 않도록 미리 만들어 둠)
const SANITIZE_CHAR_MAP = Object.freeze({
  ':': '：', '/': '／', '\\': '￥', '*': '＊', '?': '？',
  '"': '”', '<': '＜', '>': '＞', '|': '｜', '.': '．'
});
const SANITIZE_PATTERN_WITH_DOT = /[:/\\*?"<>|.]/g;
const SANITIZE_PATTERN_NO_DOT = /[:/\\*?"<>|]/g;
const sanitizeReplace = (match) => SANITIZE_CHAR_MAP[match];

function sanitizeText(text, includeDot = true) {
  if (!text) return "";

  text = text.normalize('NFKC');

  text = text.replace(/[\u200B-\u200D\uFEFF\uFE0F]/g, '');

  text = text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');

  text = text.replace(/\s+/g, ' ');

  return text.replace(includeDot ? SANITIZE_PATTERN_WITH_DOT : SANITIZE_PATTERN_NO_DOT, sanitizeReplace).trim();
}

// Functions for time macros
// 게시일(post.published)에서 num번째 값 (1: 연, 2: 월, 3: 일, 4: 시, 5: 분)
function getDate(post, num) {
  let replaced = /(\d+)-(\d+)-(\d+)[T\s](\d+):(\d+):(\d+)/.exec(post.published);
  if (replaced == null) {
    replaced = ["0", "0000", "00", "00", "00", "00", "00"];
  }
  return replaced[num];
}

// 지금 시각(dateNow)에서 query번째 값 (1: 연, 2: 월, 3: 일, 4: 시, 5: 분)
// convertMacrosInPath는 한 번 변환하는 동안 같은 dateNow를 넘겨서 $Nhh$와 $Nmm$이 서로 다른 분에 걸치지 않게 함
function getDateNow(query, dateNow = new Date(Date.now())) {
  const replaced = [
    dateNow,
    dateNow.getFullYear().toString(),
    (dateNow.getMonth() + 1).toString(),
    dateNow.getDate().toString(),
    dateNow.getHours().toString(),
    dateNow.getMinutes().toString(),
  ];
  return replaced[query].padStart(2, "0");
}

// Downloading functions
// ctx: { settings, post } (downloadPost 참고)
function collectContent(type, ctx) {
  const { settings, post } = ctx;
  const cbRemoveDupByUrl = settings.cbRemoveDupByUrl;
  const isImages = type === 'image';
  const files = isImages ? post.images : post.attachments; // API 응답을 확장자로 분류해 둔 목록 (classifyFiles 참고)

  const seenUrls = new Set(); // cbRemoveDupByUrl 이 켜져 있을 때 같은 URL을 걸러내기 위한 Set
  let validIndex = 1; // 다운로드 가능한 항목만 체크하기 위한 변수

  return files.reduce((acc, file) => {
    const urlPart = file.url;

    // cbRemoveDupByUrl 은 checkbox Remove Duplicate By URL 로, 확장프로그램의 설정 페이지에서 체크박스 형식으로 존재함.
    if (cbRemoveDupByUrl && seenUrls.has(urlPart)) return acc;

    //Extract extension from URL (서버에 저장된 해시 파일명), not in start or end
    const urlLastSlash = urlPart.lastIndexOf('/');
    const fileNameFromUrl = urlPart.substring(urlLastSlash + 1);
    const urlDotIdx = fileNameFromUrl.lastIndexOf('.');

    let extension = (urlDotIdx > 0 && urlDotIdx < fileNameFromUrl.length - 1)
      ? fileNameFromUrl.substring(urlDotIdx)
      : '.txt';

    let rawFileName = file.name || `file_${validIndex}${extension}`; // 원본 파일명이 없으면 file_번호.확장자

    //The same extension check and extraction, as for URL
    let finalNameOnly = rawFileName;
    const lastDotIndex = rawFileName.lastIndexOf('.');

    if (lastDotIndex > 0 && lastDotIndex < rawFileName.length - 1) { // 원본 파일명에 확장자가 있으면 그것을 사용
      extension = rawFileName.substring(lastDotIndex);
      finalNameOnly = rawFileName.substring(0, lastDotIndex);
    }

    if (cbRemoveDupByUrl) seenUrls.add(urlPart);

    // temp_url이 있으면 그대로, 아니면 ?f= (서버가 원본 파일명으로 내려주게 하는 파라미터)를 붙인 /data 주소
    const url = file.downloadUrl || `${urlPart}?f=${encodeURIComponent(rawFileName)}`;
    acc.push({
      index: validIndex++,
      url: url,
      recordId: fileRecordId(url, rawFileName), // 파일 기록 id (실제로 받는 주소의 해시. shared.js 참고)
      name: sanitizeText(finalNameOnly, false),
      extension: extension,
      thumbnail: !!file.previewOnly, // 원본 대신 미리보기(썸네일)로 받는 파일 ($Thumbnail$ 매크로)
    });

    return acc;
  }, []);
}

// batchId → 본문 텍스트 파일의 Blob URL (Chromium만. Firefox는 Blob을 그대로 보내고 백그라운드가 해제함)
const textBlobUrls = new Map();

function revokeTextBlobUrl(batchId) {
  const url = textBlobUrls.get(batchId);
  if (!url) return;
  textBlobUrls.delete(batchId);
  URL.revokeObjectURL(url);
}

// 게시글 키 "service/user/post" (p: 기록과 새 형식 f: 기록의 앞부분)
function postKeyOf(post) {
  return `${post.service}/${post.userID}/${post.pageID}`;
}

// 게시글 하나에서 받을 파일 목록과 저장 경로를 만듦 (보내지는 않음)
// 실제 다운로드(downloadPost)와 기록 이전(migrateRecords)이 같은 경로를 만들도록 한 곳에 둠
// 순서(본문 → 이미지 → 첨부파일)가 makeUniqueInBatch의 " (2)" 번호를 정하므로 바꾸지 않음
// 반환: { text: { content, filename, recordKey } | null, files: [{ type, url, filename, recordKey }] }
function planPostFiles(ctx, skipWholePost = false) {
  const { settings, post } = ctx;
  const postKey = postKeyOf(post);
  const usedNames = new Set(); // 이번 배치에서 이미 쓴 파일 경로 (makeUniqueInBatch 참고)
  let text = null;
  if (settings.cbDlText == true && !skipWholePost) {
    const content = htmlToText(post.content);
    if (content) {
      text = {
        content: content,
        filename: makeUniqueInBatch(convertMacrosInPath(settings.txtBasePath + "/" + settings.txtTextPath, post) + ".txt", usedNames),
        recordKey: fileRecordKey(postKey, FILE_TEXT_RECORD_ID),
      };
    }
  }
  const files = [];
  for (const [type, enabled] of [['image', settings.cbDlImages == true], ['attachment', settings.cbDlAttachments == true]]) {
    if (!enabled) continue;
    for (const item of collectContent(type, ctx)) {
      try {
        files.push({
          type: type,
          url: item.url,
          filename: makeUniqueInBatch(getSavePathAndName(type, item, ctx), usedNames),
          recordKey: fileRecordKey(postKey, item.recordId),
        });
      } catch (error) {
        console.error(`planPostFiles (${type}): Error processing item ${item.index}:`, error);
      }
    }
  }
  return { text, files };
}

// text: planPostFiles의 text
function dlText(text, batchId) {
  const blob2 = new Blob([text.content], { type: "text/plain" });
  const filename = text.filename;

  // isText: 본문 텍스트 파일은 게시글 성공 여부 집계에서 따로 취급 (event_page.js의 checkBatchCompletion 참고)
  // recordKey: 파일 기록 키 (event_page.js의 markDownloaded 참고)
  if (isChromium() == true) {
    // 백그라운드가 다운로드를 끝낼 때까지(재시도 포함) URL이 필요하므로 바로 해제하지 않고,
    // 배치 결과가 오거나 배치를 잃어버린 것으로 볼 때 revokeTextBlobUrl에서 해제
    const blob3 = URL.createObjectURL(blob2);
    textBlobUrls.set(batchId, blob3);
    chrome.runtime.sendMessage({
      type: "download",
      url: blob3,
      filename: filename,
      batchId: batchId,
      isText: true,
      recordKey: text.recordKey,
    });
  } else {
    chrome.runtime.sendMessage({
      type: "blob",
      blob: blob2,
      filename: filename,
      batchId: batchId,
      isText: true,
      recordKey: text.recordKey,
    });
  }
}

// 한 게시글 안에서 서로 다른 파일이 같은 경로가 되면 " (2)", " (3)"…을 붙여 구분.
// 덮어쓰기 모드에서 서로 덮어쓰지 않게 하고, 다시 받아도 항상 같은 이름이 나오게 함.
// usedNames: 이번 배치에서 이미 쓴 경로 (Windows는 대소문자를 구분하지 않으므로 소문자로 저장)
function makeUniqueInBatch(filename, usedNames) {
  const slashIdx = filename.lastIndexOf('/');
  const dotIdx = filename.lastIndexOf('.');
  const hasExt = dotIdx > slashIdx + 1;
  const stem = hasExt ? filename.substring(0, dotIdx) : filename;
  const ext = hasExt ? filename.substring(dotIdx) : '';

  let candidate = filename;
  for (let n = 2; usedNames.has(candidate.toLowerCase()); n++) {
    candidate = `${stem} (${n})${ext}`;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

// $ImageCounter$ / $ImageCounter#X$, $AttCounter$ / $AttCounter#X$ (파일마다 새로 만들지 않도록 미리 만들어 둠. replace가 lastIndex를 0으로 되돌리므로 같이 써도 됨)
const SAVE_PATH_CONFIG = {
  'image': { pathKey: 'txtImagesPath', prefix: 'Image', counterRegex: /\$ImageCounter(?:#(\d+))?\$/g },
  'attachment': { pathKey: 'txtAttachmentsPath', prefix: 'Att', counterRegex: /\$AttCounter(?:#(\d+))?\$/g },
};

function getSavePathAndName(type, item, ctx) {
  const { settings, post } = ctx;
  const { pathKey, prefix, counterRegex } = SAVE_PATH_CONFIG[type];
  const path = settings[pathKey];
  // $Thumbnail$: 미리보기로 받는 파일이면 설정한 문구(기본 "_Thumbnail"), 아니면 빈 문자열
  // (예: $ImageCounter#3$$Thumbnail$ → 001_Thumbnail). 문구 안의 일반 매크로도 바뀌도록 먼저 넣음
  const thumbnailText = item.thumbnail ? settings.txtThumbnailText.replace(/[\/\\]/g, '_') : '';
  let query = convertMacrosInPath(settings.txtBasePath + "/" + path.replaceAll('$Thumbnail$', thumbnailText), post);

  // Search $PrefixCounter$ or $PrefixCounter#X$
  query = query.replace(counterRegex, (match, padValue) => {
    const indexStr = String(item.index);
    return padValue ? indexStr.padStart(Number(padValue), "0") : indexStr;
  });

  return query.replaceAll(`$${prefix}Name$`, item.name) + item.extension;
}

// 게시글 하나에서 값이 정해지는 매크로 [매크로, 값] 목록 (바꾸는 순서 그대로). post는 만든 뒤 바뀌지 않으므로 게시글마다 한 번만 만듦
// 파일마다 부르는 convertMacrosInPath가 sanitizeText / 날짜 파싱을 반복하지 않도록 함
const postMacroCache = new WeakMap();

function getPostMacros(post) {
  let macros = postMacroCache.get(post);
  if (!macros) {
    macros = [
      ["$PlatformName$", getPlatformName(post)],
      ["$UserName$", getUserName(post)],
      ["$UserID$", getUserID(post)],
      ["$Title$", getTitle(post)],
      ["$PageID$", getPageID(post)],
      ["$ImagesCount$", getImagesCount(post)],
      ["$AttsCount$", getAttachmentsCount(post)],
      ["$YYYY$", getDate(post, 1)],
      ["$YY$", getDate(post, 1).slice(-2)],
      ["$MM$", getDate(post, 2)],
      ["$DD$", getDate(post, 3)],
      ["$hh$", getDate(post, 4)],
      ["$mm$", getDate(post, 5)],
    ];
    postMacroCache.set(post, macros);
  }
  return macros;
}

// query 안의 매크로를 post의 값으로 바꿈
// 앞에서 넣은 값 안의 매크로도 뒤 단계에서 바뀌므로 (예전과 같게) 순서대로 하나씩 replaceAll
function convertMacrosInPath(query, post) {
  const dateNow = new Date(Date.now()); // $N…$ 매크로는 모두 이 한 시각을 씀
  for (const [macro, value] of getPostMacros(post)) {
    query = query.replaceAll(macro, value);
  }
  query = query.replaceAll("$NYYYY$", getDateNow(1, dateNow));
  query = query.replaceAll("$NYY$", getDateNow(1, dateNow).slice(-2));
  query = query.replaceAll("$NMM$", getDateNow(2, dateNow));
  query = query.replaceAll("$NDD$", getDateNow(3, dateNow));
  query = query.replaceAll("$Nhh$", getDateNow(4, dateNow));
  query = query.replaceAll("$Nmm$", getDateNow(5, dateNow));
  return query.trim();
}

function dlFile(type, url, filename, batchId, recordKey = null) {
  chrome.runtime.sendMessage({
    type: type,
    url: url,
    filename: filename,
    batchId: batchId,
    recordKey: recordKey, // 파일 기록 키 "service/user/post/<id>" (shared.js의 fileRecordId 참고)
  });
}

// Utility function
function isChromium() {
  const s = chrome.runtime.getURL("");
  if (/chrome/.test(s) == true) {
    return true;
  } else return false;
}

// storage에서 읽은 값(str)으로 이번 다운로드에 쓸 설정을 만듦. 다운로드 도중에 바뀌지 않도록 고정(freeze)
function buildSettings(str) {
  return Object.freeze({
    txtBasePath: str.txtBasePath,
    txtTextPath: str.txtTextPath,
    txtImagesPath: str.txtImagesPath,
    txtAttachmentsPath: str.txtAttachmentsPath,
    cbRemoveDupByUrl: str.cbRemoveDupByUrl,
    // 설정 전(undefined)에는 shared.js의 기본값 (kemono 원본 건너뛰기는 켜짐, 미리보기 전용 건너뛰기는 꺼짐)
    cbSkipKemonoOrigin: (str.cbSkipKemonoOrigin ?? DEFAULT_SETTINGS.cbSkipKemonoOrigin) === true,
    cbSkipPreviewOnly: (str.cbSkipPreviewOnly ?? DEFAULT_SETTINGS.cbSkipPreviewOnly) === true,
    txtThumbnailText: str.txtThumbnailText ?? DEFAULT_THUMBNAIL_TEXT, // $Thumbnail$ 매크로에 들어갈 문구 (기본값은 shared.js)
    txtNotificationFormat: str.txtNotificationFormat, // 비었으면 downloadPost에서 기본 문구 사용
    cbDlText: str.cbDlText,
    cbDlImages: str.cbDlImages,
    cbDlAttachments: str.cbDlAttachments,
    // 작가 일괄 다운로드에서만 씀 (따로 storage를 읽지 않도록 getImage에서 함께 읽음)
    txtExcludeKeywords: str.txtExcludeKeywords, // 지난번에 쓴 제외 키워드 (prompt 기본값)
    selSkipDownloaded: str.selSkipDownloaded, // 'record'면 이미 모두 받은 게시글은 API 요청 없이 건너뜀
  });
}

// Main functions
// force: 받은 기록(건너뛰기)을 무시하고 다시 받기. 게시글 페이지에서만 적용되고 작가 페이지에서는 무시함
async function main(str, force = false) {
  const settings = buildSettings(str);

  const page = parsePagePath();
  if (!page) return;
  // 작가 일괄 다운로드는 한 번에 하나만. 게시글 하나 받기는 일괄 다운로드 중에도 따로 진행됨 (결과도 따로 표시)
  if (creatorRun && !page.pageID) return;

  if (page.pageID) {
    await downloadSinglePost(settings, page, force === true);
  } else {
    await downloadCreator(settings, page);
  }
}

function showPostFetchError(error, body = '') {
  const notFound = error instanceof PostNotFoundError;
  showToast(
    '❌ ' + chrome.i18n.getMessage(notFound ? 'notify_post_not_found_title' : 'notify_post_fetch_failed_title'),
    body || (notFound ? '' : String(error.message || error)),
    '',
    'error',
    notFound ? '' : chrome.i18n.getMessage('notify_server_issue_hint')
  );
}

// 게시글 페이지: 현재 게시글 하나를 다운로드
async function downloadSinglePost(settings, page, force = false) {
  // 게시글 정보를 API로 받아옴. 아래 매크로 변환과 다운로드 목록이 모두 이것을 사용
  let post;
  try {
    post = await fetchPostData(page.service, page.userID, page.pageID, undefined, settings);
  } catch (error) {
    console.error('main: failed to fetch post', error);
    showPostFetchError(error);
    return;
  }
  await downloadPost({ settings, post, force });
}

// ctx.post의 게시글 하나를 ctx.settings대로 하나의 배치로 다운로드하고 batchId를 반환
// run: 작가 일괄 다운로드에서 부를 때 그 실행 상태(creatorRun). 게시글 하나만 받을 때는 null
async function downloadPost(ctx, run = null) {
  const { settings, post } = ctx;
  const force = ctx.force === true; // 받은 기록 무시 (게시글 하나 받기에서만 true)
  // 배치 ID 생성 (유저ID_페이지ID_타임스탬프)
  const batchId = `${getUserID(post)}_${getPageID(post)}_${Date.now()}`;

  // 알림 문구는 지금(게시글 정보가 있는 시점) 미리 만들어 둠.
  // 완료 시점에는 사용자가 다른 페이지로 이동했거나 다음 게시글로 넘어갔을 수 있어 그때 매크로를 변환하면 엉뚱한 제목이 나옴
  const notificationText = convertMacrosInPath(settings.txtNotificationFormat || DEFAULT_NOTIFICATION_FORMAT, post);

  // 작가 일괄 다운로드면 결과를 모아서 마지막에 한 번만 알림 (handleBatchResult 참고).
  // 게시글 하나만 받을 때는 끝날 때까지 진행 상황 알림을 띄움 (결과보다 먼저 등록해야 하므로 여기서 시작)
  if (run) run.pendingBatchIds.add(batchId);
  else startPostProgress(batchId);

  // 배치 시작 알림
  chrome.runtime.sendMessage({
    type: "batch-start",
    batchId: batchId,
    notificationText: notificationText,
    postKey: postKeyOf(post), // 게시글별 다운로드 기록용
    postTitle: typeof post.title === 'string' ? post.title.substring(0, POST_TITLE_MAX) : '', // p: 기록에 저장할 제목 (다운로드 기록 탭 표시용)
    creatorName: post.userName && post.userName !== post.userID ? String(post.userName).substring(0, POST_TITLE_MAX) : '', // c: 기록에 저장할 작가 이름
    force: force,
  });

  // 원본 대신 미리보기로 받는 파일이 있으면 이유별로 알림 (작가 일괄 다운로드에서는 이유마다 한 번만)
  const { previewFiles, skipped, previewSkipped, skipWholePost } = postSkipInfo(settings, post);
  if (previewFiles.length > 0 || skipped > 0 || previewSkipped > 0) warnPreviewOnly(post, previewFiles, skipped, previewSkipped, run);
  if (skipWholePost) debugLog(`게시글 ${post.pageID}: 받을 수 있는 파일이 없어 본문도 받지 않고 건너뜀`);

  let sent = 0;
  try {
    const plan = planPostFiles(ctx, skipWholePost);
    if (plan.text) {
      dlText(plan.text, batchId);
      sent++;
    }
    // 시작 간격은 백그라운드 pumpQueue가 지키므로 기다리지 않고 바로 보냄
    for (const file of plan.files) {
      dlFile("download", file.url, file.filename, batchId, file.recordKey);
      sent++;
    }
  } finally {
    // 배치 종료 알림 (모든 다운로드 요청 전송 완료). 도중에 오류가 나도 보내야 결과 알림이 뜸
    chrome.runtime.sendMessage({ type: "batch-end", batchId: batchId });
    debugLog(`배치 ${batchId} 전송 완료: 파일 ${sent}개`);
  }
  return batchId;
}

// 게시글에서 썸네일로 받는 파일 / 건너뛴 파일 개수와, 게시글 전체를 건너뛸지 (downloadPost와 기록 이전이 같은 규칙을 쓰도록)
//   previewFiles: 원본 대신 미리보기(썸네일)로 받는 파일, skipped: origin이 kemono라서 건너뛴 파일 수 (모두 첨부파일)
//   previewSkipped: 썸네일로도 받지 않고 건너뛴 파일 수 (cbSkipPreviewOnly). 받지 않는 종류의 파일은 세지 않음
//   skipWholePost: 건너뛰기 설정(cbSkipPreviewOnly)이 켜져 있고, 원본을 받을 수 없어 건너뛴 파일만 있고 받을 파일이 하나도 남지 않음
//                  → 본문도 받지 않음 (본문 파일 하나 때문에 게시글 폴더가 생기지 않도록 게시글 전체를 건너뜀)
function postSkipInfo(settings, post) {
  const previewFiles = [
    ...(settings.cbDlImages == true ? post.images : []),
    ...(settings.cbDlAttachments == true ? post.attachments : []),
  ].filter((file) => file.previewOnly);
  const skipped = settings.cbDlAttachments == true ? post.kemonoSkipped : 0;
  const previewSkipped = (settings.cbDlImages == true ? post.previewSkipped.images : 0) + (settings.cbDlAttachments == true ? post.previewSkipped.attachments : 0);
  const remainingFiles = (settings.cbDlImages == true ? post.images.length : 0) + (settings.cbDlAttachments == true ? post.attachments.length : 0);
  const skipWholePost = settings.cbSkipPreviewOnly && previewSkipped + skipped > 0 && remainingFiles === 0;
  return { previewFiles, skipped, previewSkipped, skipWholePost };
}

// skipped: origin이 kemono라서 받지 않고 건너뛴 파일 수
// previewSkipped: 원본을 받을 수 없어서(cbSkipPreviewOnly) 썸네일로도 받지 않고 건너뛴 파일 수
// run: 작가 일괄 다운로드 실행 상태 (있으면 이유마다 한 번만 안내). 게시글 하나만 받을 때는 null
function warnPreviewOnly(post, previewFiles, skipped, previewSkipped = 0, run = null) {
  const counts = { missing: 0, kemono: 0 };
  for (const file of previewFiles) counts[file.previewOnly]++;
  debugLog(`게시글 ${post.pageID}: 미리보기(썸네일)로 받는 파일 ${previewFiles.length}개 (원본 없음 ${counts.missing}, kemono ${counts.kemono}), kemono라서 건너뛴 파일 ${skipped}개, 원본 없음으로 건너뛴 파일 ${previewSkipped}개`);
  let reasons = Object.keys(counts).filter((reason) => counts[reason] > 0 || (reason === 'kemono' && skipped > 0));
  if (previewSkipped > 0) reasons.push('skipPreview'); // 이 이유도 작가 일괄 다운로드에서 한 번만 안내
  if (run) {
    reasons = reasons.filter((reason) => !run.previewWarned.has(reason));
    if (reasons.length === 0) return;
    reasons.forEach((reason) => run.previewWarned.add(reason));
  }
  const bodyKeys = { missing: 'notify_preview_only_body', kemono: 'notify_preview_kemono_body', skipPreview: 'notify_preview_skipped_body' };
  const lines = reasons.map((reason) => chrome.i18n.getMessage(bodyKeys[reason]));
  if (previewFiles.length > 0) lines.push(chrome.i18n.getMessage('notify_preview_quality'));
  let stats;
  if (run) {
    stats = chrome.i18n.getMessage('notify_preview_only_once');
  } else {
    const parts = [];
    if (previewFiles.length > 0) parts.push(chrome.i18n.getMessage('notify_preview_only_count', [previewFiles.length.toString()]));
    if (skipped > 0) parts.push(chrome.i18n.getMessage('notify_kemono_skipped_count', [skipped.toString()]));
    if (previewSkipped > 0) parts.push(chrome.i18n.getMessage('notify_preview_skipped_count', [previewSkipped.toString()]));
    stats = parts.join(' · ');
  }
  showToast(
    '⚠️ ' + chrome.i18n.getMessage('notify_preview_only_title'),
    lines.join('\n'),
    stats,
    'warning'
  );
}

// === 작가 페이지 일괄 다운로드 ===
// 진행 중인 작가 일괄 다운로드 상태. 없으면 null
// { total, excluded, sent, fetchFailed, cancelled, abort, dispatchDone, pendingBatchIds, skippedPosts, previewWarned, files, filesFailed, filesCancelled, progress, pollTimer, lastQueueStatus, ... }
let creatorRun = null;

async function downloadCreator(settings, page) {
  // 받을 페이지 선택. 목록을 불러오기 전에 물어서 필요한 페이지만 요청함. 취소하면 다운로드하지 않음
  const selection = askCreatorPages();
  if (!selection) return;
  const pages = selection.pages; // null이면 모든 페이지

  const progress = showProgressToast(chrome.i18n.getMessage('notify_creator_loading'));
  let posts;
  try {
    posts = await fetchCreatorPosts(page.service, page.userID, pages);
  } catch (error) {
    console.error('downloadCreator: failed to fetch post list', error);
    progress.remove();
    showPostFetchError(error);
    return;
  }
  progress.remove();

  if (posts.length === 0) {
    showToast('ℹ️ ' + chrome.i18n.getMessage('notify_creator_no_posts'), '', '', 'warning');
    return;
  }

  // 제외 키워드 입력. 이 작가의 제외 단어가 있으면 그것을, 없으면 공용 단어(지난번에 새 작가에게 쓴 단어)를 기본값으로. 취소하면 다운로드하지 않음
  const creatorKey = `${page.service}/${page.userID}`;
  const ownKeywords = await getCreatorExcludeKeywords(creatorKey);
  const input = prompt(
    (pages ? chrome.i18n.getMessage('prompt_creator_selected_pages', [formatPageSelection(pages)]) + '\n' : '') +
    chrome.i18n.getMessage('prompt_creator_exclude', [posts.length.toString()]) + '\n\n' + chrome.i18n.getMessage('notify_creator_navigation'),
    effectiveExcludeKeywords(ownKeywords, settings.txtExcludeKeywords)
  );
  if (input === null) return;
  // 입력한 단어는 이 작가의 제외 단어로 저장 (새 게시글 확인에도 씀)
  // 공용 단어는 작가별 단어가 없던 작가에게 쓴 경우만 바꿈 (단어가 다른 작가를 오가며 받을 때 공용 단어가 계속 바뀌지 않도록)
  sendCreatorMeta(creatorKey, { excludeKeywords: input.trim() });
  if (ownKeywords === null) chrome.storage.local.set({ txtExcludeKeywords: input.trim() });

  const keywords = parseExcludeKeywords(input);
  const ids = posts.filter((post) => !isExcludedTitle(post.title, keywords)).map((post) => post.id);
  const excluded = posts.length - ids.length;
  if (ids.length === 0) {
    showToast('ℹ️ ' + chrome.i18n.getMessage('notify_creator_all_excluded'), '', '', 'warning');
    return;
  }
  // 제외한 게시글이 있으면 몇 개를 받는지 한 번 더 확인
  if (excluded > 0 && !confirm(chrome.i18n.getMessage('confirm_creator_download_excluded', [posts.length.toString(), excluded.toString(), ids.length.toString()]))) return;

  const run = {
    total: ids.length,
    excluded: excluded,
    sent: 0,
    fetchFailed: 0,
    cancelled: false,
    abort: new AbortController(), // 취소하면 진행 중인 API 요청과 대기를 바로 끝냄
    dispatchDone: false,
    pendingBatchIds: new Set(),
    batchProgress: new Map(), // batchId → 마지막으로 받은 batch-progress (배치 결과가 오거나 잃어버리면 지움)
    skippedPosts: 0,
    previewWarned: new Set(), // 미리보기로 받는 파일 안내를 이미 띄운 이유 ('missing' / 'kemono' / 'skipPreview')
    files: 0,
    filesFailed: 0,
    filesCancelled: 0,
    progress: null,
    pollTimer: null, // 백그라운드 상태 확인 반복 (startCreatorPoll 참고)
    failedPosts: [], // 파일이 하나라도 실패한 게시글 주소 (끝날 때 콘솔에 표시)
  };
  run.progress = showProgressToast('', () => cancelCreatorRun(run));
  creatorRun = run;
  debugLog(`작가 일괄 다운로드 시작: 게시글 ${ids.length}개 (제외 ${excluded}개, 페이지 ${pages ? formatPageSelection(pages) : '전체'})`);
  run.postUrl = (pageID) => `${location.origin}/${page.service}/user/${page.userID}/post/${pageID}`;
  // 진행 알림 = 기본 문구(run.baseText) + 멈춘 이유(run.stateLine). 취소 중에는 취소 문구가 대신 표시됨
  run.baseText = '';
  run.stateLine = '';
  run.render = () => {
    if (run.cancelled || creatorRun !== run) return;
    run.progress.update(run.baseText + (run.stateLine ? '\n' + run.stateLine : ''));
  };
  // 백그라운드 상태 확인 반복 시작 (실행 하나에 하나. pollCreatorRun 참고)
  startCreatorPoll(run);

  // "확장 기록" 건너뛰기 모드면 이미 모두 받은 게시글은 API 요청 없이 바로 건너뜀
  const postRecordKey = (pageID) => POST_RECORD_PREFIX + `${page.service}/${page.userID}/${pageID}`;
  const donePosts = parseSkipMode(settings.selSkipDownloaded) === 'record' ? await browser.storage.local.get(ids.map(postRecordKey)) : {};

  // 실패한 게시글은 이 목록 끝에 다시 붙여서, 나머지 게시글을 먼저 처리한 뒤 다시 시도
  const work = ids.map((id, index) => ({ id, index, tries: 0 }));
  const isDonePost = (entry) => {
    const record = donePosts[postRecordKey(entry.id)];
    return !!record && record.status === 'complete';
  };

  // 게시글 정보 요청. 결과는 { post } 또는 { error }로 돌려줌 (미리 받아 둘 때 처리되지 않은 오류가 되지 않도록)
  // 실패한 게시글을 다시 시도하는 항목이면 실패 후 CREATOR_POST_RETRY_WAIT가 지나기 전에는 요청하지 않음
  const fetchEntry = async (entry) => {
    try {
      if (entry.failedAt) {
        const waitMs = entry.failedAt + CREATOR_POST_RETRY_WAIT - Date.now();
        if (waitMs > 0) await sleep(waitMs, run.abort.signal);
      }
      return { post: await fetchPostData(page.service, page.userID, entry.id, run.abort.signal, settings) };
    } catch (error) {
      return { error };
    }
  };

  // 미리 받는 다음 게시글 정보 (하나만). { entry, result: fetchEntry(entry)의 Promise } 또는 null
  // 게시글 N의 정보를 받은 뒤 N을 보내고 N+1의 대기열 자리를 기다리는 동안 N+1의 정보를 받아 둠
  // 앞의 요청이 끝난 뒤에 시작하므로 게시글 정보 요청은 지금처럼 한 번에 하나씩만 나감
  let prefetched = null;
  const prefetchAfter = (w) => {
    for (let next = w + 1; next < work.length; next++) {
      const entry = work[next];
      if (isDonePost(entry)) continue; // 건너뛸 게시글은 요청하지 않음
      debugLog(`다음 게시글 ${entry.id} 정보 미리 요청${entry.tries > 0 ? ` (재시도 ${entry.tries}/${CREATOR_POST_RETRY})` : ''}`);
      return { entry, result: fetchEntry(entry) };
    }
    return null; // 지금 목록에는 더 없음 (실패해서 뒤에 붙는 항목은 그 차례에 요청)
  };

  for (let w = 0; w < work.length; w++) {
    if (run.cancelled) break;
    const entry = work[w];
    const pageID = entry.id;
    const label = `[${entry.index + 1}/${run.total}]${entry.tries > 0 ? ` (재시도 ${entry.tries}/${CREATOR_POST_RETRY})` : ''}`;
    run.baseText = chrome.i18n.getMessage('notify_creator_progress', [Math.min(w + 1, run.total).toString(), run.total.toString()]);
    run.render();

    if (isDonePost(entry)) {
      run.skippedPosts++;
      debugLog(`${label} 게시글 ${pageID} 건너뜀 (이미 모두 받음)`);
      continue;
    }

    // 백그라운드에 받을 파일이 많이 쌓여 있으면 줄어들 때까지 기다렸다가 다음 게시글로
    try {
      if (entry.failedAt) {
        const waitMs = entry.failedAt + CREATOR_POST_RETRY_WAIT - Date.now();
        if (waitMs > 0) {
          debugLog(`${label} 게시글 ${pageID} 다시 시도까지 ${Math.ceil(waitMs / 1000)}초 대기`);
          await sleep(waitMs, run.abort.signal);
        }
      }
      await waitForQueueRoom(run);
    } catch (error) {
      break; // 취소됨
    }

    debugLog(`${label} 게시글 ${pageID} 정보 요청`);
    // 미리 받아 둔(받는 중인) 정보가 이 게시글 것이면 그것을 쓰고, 아니면 지금 요청
    const pending = prefetched && prefetched.entry === entry ? prefetched.result : fetchEntry(entry);
    prefetched = null;
    try {
      const result = await pending;
      // 이 게시글을 보내고 다음 게시글의 대기열 자리를 기다리는 동안 다음 게시글 정보를 받아 둠 (실패한 경우에도)
      if (!run.cancelled) prefetched = prefetchAfter(w);
      if (result.error) throw result.error; // 아래 catch에서 바로 요청했을 때와 똑같이 처리
      const post = result.post;
      debugLog(`${label} 게시글 ${pageID} "${post.title}": 이미지 ${post.images.length}개, 첨부파일 ${post.attachments.length}개`);
      await downloadPost({ settings, post }, run);
      run.sent++;
      // 방금 보낸 파일만큼 대기열이 늘었으므로 받아 둔 queue-status는 오래됨 → 다음 waitForQueueRoom에서 새로 확인
      run.lastQueueStatus = null;
    } catch (error) {
      if (error instanceof CancelledError) break;
      console.error(`downloadCreator: post ${pageID} failed`, error);
      // 없는 게시글(404)은 다시 해도 소용없으므로 바로 실패. 그 외에는 뒤로 미뤘다가 다시 시도
      if (!(error instanceof PostNotFoundError) && entry.tries < CREATOR_POST_RETRY) {
        work.push({ ...entry, tries: entry.tries + 1, failedAt: Date.now() });
        debugLog(`${label} 게시글 ${pageID} 실패: ${error.message || error} → 다음 게시글 먼저, 목록 끝에서 다시 시도`);
      } else {
        debugLog(`${label} 게시글 ${pageID} 실패: ${error.message || error}`);
        run.fetchFailed++;
      }
    }
  }

  run.dispatchDone = true;
  debugLog(`게시글 전송 끝 (보낸 게시글 ${run.sent}개, 불러오기 실패 ${run.fetchFailed}개${run.cancelled ? ', 취소됨' : ''}). 남은 배치 ${run.pendingBatchIds.size}개`);
  if (!run.cancelled) {
    // 남은 다운로드를 기다리는 동안에도 취소할 수 있음
    run.baseText = chrome.i18n.getMessage('notify_creator_waiting');
    run.render();
  }
  // 기다리는 동안 남은 파일 수 표시는 상태 확인 반복(pollWaitStatus)이 함. 바로 한 번 확인
  if (!run.cancelled) pollCreatorRunSoon(run, 0);
  finishCreatorRunIfDone();
}

// === 작가 일괄 다운로드 상태 확인 반복 ===
// 작가 일괄 다운로드 하나에 타이머 하나(run.pollTimer). 한 번 확인할 때 실행 상태에 따라 요청을 하나만 보냄
//   취소됨: batch-status (취소 중 남은 파일 수)
//   게시글 전송 끝: batch-status (다운로드 완료 대기 중 남은 파일 수)
//   그 외: queue-status (멈춘 이유 표시, waitForQueueRoom에 결과 전달)
const CREATOR_POLL_FAST = 1000; // 대기열이 줄기를 기다리거나 취소 중일 때 확인 간격 (ms)
const CREATOR_POLL_SLOW = 2000; // 그 외 확인 간격 (ms)
// 완료 대기 / 취소 중에는 batch-progress 푸시가 알림을 갱신하므로 batch-status 확인은 안전장치로 느리게 함
// (놓친 푸시 보정, 쉬는 시간 카운트다운, 잃어버린 배치 감지)
const CREATOR_POLL_FALLBACK = 5000;
const CREATOR_LOG_INTERVAL = 15000; // 콘솔에 상태를 표시하는 간격 (ms)

function startCreatorPoll(run) {
  run.pollTimer = null;
  run.pollDue = 0; // 예약된 다음 확인 시각
  run.pollBusy = false; // 요청을 보내고 응답을 기다리는 중
  run.pollSoon = false; // 요청 중에 바로 확인해 달라는 요청이 옴 → 끝나면 바로 다시 확인
  run.lastQueueStatus = null; // 마지막으로 받은 queue-status (못 받았거나 오래되어 쓸 수 없으면 null)
  run.queueWaiters = []; // 다음 queue-status를 기다리는 waitForQueueRoom (resolve 함수)
  run.lastStatusLog = 0;
  run.lastWaitLog = 0;
  pollCreatorRunSoon(run, CREATOR_POLL_SLOW);
}

// 늦어도 delay 뒤에 한 번 확인하도록 예약 (이미 더 빨리 예약되어 있으면 그대로)
function pollCreatorRunSoon(run, delay) {
  if (creatorRun !== run) return;
  if (run.pollBusy) {
    // 진행 중인 요청이 끝나면 다시 예약함. 바로 확인해야 하면 표시만 해 둠
    if (delay === 0) run.pollSoon = true;
    return;
  }
  const due = Date.now() + delay;
  if (run.pollTimer !== null && run.pollDue <= due) return;
  clearTimeout(run.pollTimer);
  run.pollDue = due;
  run.pollTimer = setTimeout(() => pollCreatorRun(run), delay);
}

async function pollCreatorRun(run) {
  run.pollTimer = null;
  if (creatorRun !== run || run.pollBusy) return; // 앞선 요청이 끝나지 않았으면 건너뜀 (끝나면 다시 예약됨)
  run.pollBusy = true;
  try {
    if (run.cancelled) await pollCancelStatus(run);
    else if (run.dispatchDone) await pollWaitStatus(run);
    else await pollQueueStatus(run);
  } catch (error) {
    console.error('pollCreatorRun', error);
  } finally {
    run.pollBusy = false;
  }
  if (creatorRun !== run) return; // 그사이 끝남
  const delay = run.pollSoon ? 0 : (run.cancelled || run.dispatchDone ? CREATOR_POLL_FALLBACK : run.waitingForRoom ? CREATOR_POLL_FAST : CREATOR_POLL_SLOW);
  run.pollSoon = false;
  pollCreatorRunSoon(run, delay);
}

// 취소 중: 정리가 끝날 때까지 남은 파일 수를 표시 (끝나면 finishCreatorRunIfDone에서 멈춤)
async function pollCancelStatus(run) {
  const status = await getBatchStatus(Array.from(run.pendingBatchIds));
  if (!status || creatorRun !== run) return;
  if (dropLostCreatorBatches(run, status)) return; // 남은 배치를 모두 잃어버려 끝남
  renderCreatorCancelStatus(run, status);
}

// 취소 중 알림 갱신. status는 batch-status 응답이고, 없으면 푸시로 받아 둔 값을 합산해 씀
function renderCreatorCancelStatus(run, status = null) {
  status = status || sumBatchProgress(run);
  if (!status) return;
  run.progress.update(cancellingText(status), false);
}

// 완료 대기 알림 갱신 (남은 파일 수와 쉬는 중 표시). status는 batch-status 응답이고, 없으면 푸시로 받아 둔 값을 합산해 씀
function renderCreatorWaitStatus(run, status = null) {
  status = status || sumBatchProgress(run);
  if (!status) return;
  run.baseText = chrome.i18n.getMessage('notify_creator_waiting') + '\n' +
    chrome.i18n.getMessage('notify_creator_waiting_files', [status.remaining.toString(), status.retrying.toString()]);
  // 기다리는 동안에도 실패가 몰려 쉬는 중이면 표시 (이전에는 queue-status 확인이 이 줄을 갱신함)
  run.stateLine = status.paused > 0 ? chrome.i18n.getMessage('notify_status_paused', [Math.ceil(status.paused / 1000).toString()]) : '';
  run.render();
}

// 대기 중인 모든 배치의 batch-progress를 합침. 아직 푸시를 받지 못한 배치가 있으면 합계가 틀리므로 null
// (그 경우 확인 반복의 batch-status가 갱신함). paused는 배치마다 같은 백그라운드 값이라 가장 큰 값을 씀
function sumBatchProgress(run) {
  if (run.pendingBatchIds.size === 0) return null;
  const sum = { total: 0, done: 0, remaining: 0, retrying: 0, paused: 0 };
  for (const batchId of run.pendingBatchIds) {
    const p = run.batchProgress.get(batchId);
    if (!p) return null;
    sum.total += p.total;
    sum.done += p.done;
    sum.remaining += p.remaining;
    sum.retrying += p.retrying;
    sum.paused = Math.max(sum.paused, p.paused);
  }
  return sum;
}

// 게시글 전송 끝: 남은 파일 수를 알림에 표시하고, 15초마다 콘솔에 파일별 상태를 표시
async function pollWaitStatus(run) {
  // 파일별 목록은 디버그 로그를 남길 때만 요청
  const logNow = DEBUG_LOG && Date.now() - run.lastWaitLog >= CREATOR_LOG_INTERVAL;
  const status = await getBatchStatus(Array.from(run.pendingBatchIds), logNow);
  if (!status || creatorRun !== run) return;
  if (dropLostCreatorBatches(run, status)) return; // 남은 배치를 모두 잃어버려 끝남
  if (run.cancelled) return;
  renderCreatorWaitStatus(run, status);
  if (logNow) {
    run.lastWaitLog = Date.now();
    if (DEBUG_LOG) {
      const files = status.files || [];
      debugLog(`다운로드 완료 대기 중. 남은 배치 ${run.pendingBatchIds.size}개, 남은 파일 ${status.remaining}개 (재시도 중 ${status.retrying}개)` +
        files.map((file) => `\n  ${file.filename}: ${file.status}${file.retryCount > 0 ? ` (재시도 ${file.retryCount}/${status.maxRetry})` : ''}, 시도한 시간 ${Math.round(file.tryTime / 1000)}초`).join(''));
    }
  }
}

// 게시글 전송 중: 멈춘 이유를 알림에 표시하고, 결과를 waitForQueueRoom에 전달 (콘솔에는 15초마다)
async function pollQueueStatus(run) {
  // 이 요청을 보내기 전부터 기다리던 것만 이 결과로 깨움 (요청 중에 들어온 것은 다음 확인 결과를 받음)
  const waiters = run.queueWaiters;
  run.queueWaiters = [];
  let status = null;
  try {
    status = await browser.runtime.sendMessage({ type: 'queue-status' }) || null;
  } catch (error) {
    status = null;
  }
  run.lastQueueStatus = status;
  waiters.forEach((resolve) => resolve(status));
  if (!status || creatorRun !== run) return;
  if (status.paused > 0) {
    run.stateLine = chrome.i18n.getMessage('notify_status_paused', [Math.ceil(status.paused / 1000).toString()]);
  } else if (run.waitingForRoom) {
    run.stateLine = chrome.i18n.getMessage('notify_status_queue_full', [status.queued.toString(), status.retrying.toString()]);
  } else {
    run.stateLine = '';
  }
  run.render();
  if (Date.now() - run.lastStatusLog >= CREATOR_LOG_INTERVAL) {
    run.lastStatusLog = Date.now();
    debugLog(`백그라운드: 진행 ${status.active}/${status.max} (그중 재시도 ${status.activeRetries}), 대기열 ${status.queued}, 재시도 줄 ${status.retrying}${status.paused > 0 ? `, 실패가 몰려 ${Math.ceil(status.paused / 1000)}초 쉬는 중` : ''}, 남은 게시글 배치 ${run.pendingBatchIds.size}`);
  }
}

// 상태 확인 반복이 다음에 받는 queue-status를 기다림 (받지 못하면 null). 취소되면 CancelledError
// now가 true면 바로 확인하도록 앞당김
function nextQueueStatus(run, now) {
  return new Promise((resolve, reject) => {
    const signal = run.abort.signal;
    if (signal.aborted) return reject(new CancelledError());
    const onAbort = () => reject(new CancelledError());
    signal.addEventListener('abort', onAbort, { once: true });
    run.queueWaiters.push((status) => {
      signal.removeEventListener('abort', onAbort);
      resolve(status);
    });
    pollCreatorRunSoon(run, now ? 0 : CREATOR_POLL_FAST);
  });
}

// 백그라운드 대기열이 CREATOR_QUEUE_LIMIT보다 적어질 때까지 기다림. 취소되면 CancelledError
// 직접 요청하지 않고 상태 확인 반복(pollCreatorRun)이 받은 queue-status를 씀
async function waitForQueueRoom(run) {
  let logged = false;
  // 받아 둔 상태가 없으면(첫 게시글, 또는 방금 게시글을 보내서 오래된 경우) 바로 한 번 확인
  let status = run.lastQueueStatus || await nextQueueStatus(run, true);
  for (;;) {
    if (!status || status.queued < CREATOR_QUEUE_LIMIT) {
      if (run.waitingForRoom) {
        run.waitingForRoom = false;
        run.stateLine = '';
        run.render();
      }
      return;
    }
    if (!run.waitingForRoom) {
      // 알림에 "대기열이 가득 차서 기다리는 중" 표시 (이후 갱신은 상태 확인 반복이 함)
      run.waitingForRoom = true;
      run.stateLine = chrome.i18n.getMessage('notify_status_queue_full', [status.queued.toString(), status.retrying.toString()]);
      run.render();
    }
    if (!logged) {
      debugLog(`다운로드 대기열 ${status.queued}개 (진행 ${status.active}개) → 줄어들 때까지 다음 게시글을 기다림`);
      logged = true;
    }
    // 다음 확인(CREATOR_POLL_FAST 뒤) 결과를 기다림
    status = await nextQueueStatus(run, false);
  }
}

// 취소: 게시글 전송을 멈추고, 백그라운드에 이미 보낸 게시글의 남은 파일(대기 중 / 진행 중)도 취소하도록 요청
function cancelCreatorRun(run) {
  if (run.cancelled) return;
  run.cancelled = true;
  run.abort.abort();
  debugLog(`취소 요청: 배치 ${run.pendingBatchIds.size}개의 남은 파일 취소`);
  chrome.runtime.sendMessage({ type: 'cancel-batches', batchIds: Array.from(run.pendingBatchIds) });
  run.progress.update(chrome.i18n.getMessage('notify_creator_cancelling'), false);
  // 정리가 끝날 때까지 상태 확인 반복(pollCreatorRun)이 남은 파일 수를 표시. 바로 한 번 확인
  pollCreatorRunSoon(run, 0);
}

// 백그라운드에서 배치들의 진행 상황(개수)을 받아옴 (event_page.js의 batch-status). 실패하면 null
// detail이 true면 파일별 목록(files)도 받음 (디버그 로그용)
async function getBatchStatus(batchIds, detail = false) {
  try {
    return await browser.runtime.sendMessage({ type: 'batch-status', batchIds: batchIds, detail: detail }) || null;
  } catch (error) {
    return null;
  }
}

// === 백그라운드가 잃어버린 배치 ===
// batch-status의 unknownIds에 이만큼 연속으로 나오면 백그라운드가 배치를 잃어버린 것으로 봄
// (백그라운드가 다시 시작되어 batchMap이 비는 등). 한두 번은 정상일 수 있음:
//   - batch-start를 보내기 전에 진행 표시를 시작하므로 첫 확인 때는 아직 없을 수 있음
//   - 배치가 끝나 정리된 뒤 결과(batch-result)가 아직 도착하지 않았을 수 있음
// 확인 간격이 5초(POST_PROGRESS_INTERVAL / CREATOR_POLL_FALLBACK)라 3번 = 약 15초 (작가 일괄 다운로드는 즉시 확인이 끼면 조금 더 빠를 수 있음)
// 이전에는 1~2초 간격 × 5번 = 5~10초였는데, 15~25초 안에 감지하도록 간격에 맞춰 줄임
const LOST_BATCH_POLLS = 3;
// batchId → 연속으로 unknownIds에 나온 횟수
const unknownBatchPolls = new Map();

// 요청한 batchIds 중 이번에 잃어버린 것으로 판단된 것을 돌려줌 (백그라운드에 있는 배치는 횟수를 초기화)
function findLostBatches(batchIds, status) {
  const unknown = new Set(status.unknownIds || []);
  const lost = [];
  for (const batchId of batchIds) {
    if (!unknown.has(batchId)) {
      unknownBatchPolls.delete(batchId);
      continue;
    }
    const count = (unknownBatchPolls.get(batchId) || 0) + 1;
    if (count < LOST_BATCH_POLLS) {
      unknownBatchPolls.set(batchId, count);
      continue;
    }
    unknownBatchPolls.delete(batchId);
    lost.push(batchId);
  }
  return lost;
}

// 작가 일괄 다운로드: 잃어버린 배치는 결과를 알 수 없으므로 파일 수에 세지 않고 기다리던 목록에서 뺌.
// 그래서 작가 일괄 다운로드가 끝났으면 true
function dropLostCreatorBatches(run, status) {
  const lost = findLostBatches(Array.from(run.pendingBatchIds), status);
  if (lost.length === 0) return false;
  for (const batchId of lost) {
    run.pendingBatchIds.delete(batchId);
    run.batchProgress.delete(batchId);
    revokeTextBlobUrl(batchId);
  }
  debugLog(`백그라운드에서 사라진 배치 ${lost.length}개를 결과 없이 끝냄 (남은 배치 ${run.pendingBatchIds.size}개): ${lost.join(', ')}`);
  finishCreatorRunIfDone();
  return creatorRun !== run;
}

// 취소하는 동안 표시할 문구: 아직 정리되지 않은 파일 수
function cancellingText(status) {
  return chrome.i18n.getMessage('notify_creator_cancelling') + '\n' +
    chrome.i18n.getMessage('notify_cancel_remaining', [status.remaining.toString()]);
}

// 모든 게시글 요청을 보냈고 모든 배치 결과가 돌아왔으면 요약 알림을 띄우고 종료
function finishCreatorRunIfDone() {
  const run = creatorRun;
  if (!run || !run.dispatchDone || run.pendingBatchIds.size > 0) return;
  creatorRun = null;
  clearTimeout(run.pollTimer); // 상태 확인 반복 종료 (진행 중인 요청은 creatorRun !== run이라 결과를 버리고 다시 예약하지 않음)
  run.pollTimer = null;
  if (run.failedPosts.length > 0) debugLog(`파일이 실패한 게시글 ${run.failedPosts.length}개:\n  ` + run.failedPosts.join('\n  '));
  run.progress.remove();
  debugLog(`작가 일괄 다운로드 끝: 건너뛴 게시글 ${run.skippedPosts}개, 게시글 ${run.sent}개, 파일 ${run.files}개 중 실패 ${run.filesFailed}개, 취소 ${run.filesCancelled}개`);

  const filesOk = run.files - run.filesFailed;
  const failed = run.filesFailed > 0 || run.fetchFailed > 0;
  const lines = [chrome.i18n.getMessage('notify_creator_stats', [run.sent.toString(), filesOk.toString(), run.files.toString()])];
  if (run.excluded > 0) {
    lines.push(chrome.i18n.getMessage('notify_creator_excluded', [run.excluded.toString()]));
  }
  if (run.skippedPosts > 0) {
    lines.push(chrome.i18n.getMessage('notify_creator_skipped_posts', [run.skippedPosts.toString()]));
  }
  if (run.filesCancelled > 0) {
    lines.push(chrome.i18n.getMessage('notify_creator_cancelled_files', [run.filesCancelled.toString()]));
  }
  if (run.fetchFailed > 0) {
    lines.push(chrome.i18n.getMessage('notify_creator_fetch_failed', [run.fetchFailed.toString()]));
  }
  showToast(
    (run.cancelled ? '⏹️ ' : failed ? '⚠️ ' : '✅ ') + chrome.i18n.getMessage(run.cancelled ? 'notify_creator_cancelled_title' : 'notify_creator_complete_title'),
    lines.join('\n'),
    '',
    failed || run.cancelled ? 'warning' : 'success',
    failed ? chrome.i18n.getMessage('notify_server_issue_hint') : '',
    true
  );
}

chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
  // 배치 결과 수신 → 토스트 알림 표시
  if (request.type === "batch-result") {
    handleBatchResult(request);
    return;
  }
  // 배치 진행 상황 푸시 → 진행 알림 갱신
  if (request.type === "batch-progress") {
    handleBatchProgress(request);
    return;
  }

  // 작가 기록 지우기 결과 (백그라운드가 clear-creator-records 처리 후 보냄)
  if (request.type === "clear-creator-records-result") {
    handleClearCreatorResult(request);
    return;
  }
  // 우클릭 메뉴: 이 작가의 받은 기록 지우기
  if (request.message === "clearCreatorRecords") {
    askClearCreatorRecords();
    return;
  }

  // 기록 이전 시작 / 취소 (백그라운드가 설정 페이지의 버튼으로 보냄). 받았다는 것만 바로 답함
  if (request.message === "migrateRecords") {
    if (request.cancel === true) {
      if (migrationRun) cancelMigrationRun(migrationRun);
    } else {
      runMigration();
    }
    sendResponse({ ok: true });
    return;
  }
  if (request.type === "migration-progress") {
    handleMigrationProgress(request);
    return;
  }
  if (request.type === "migration-result") {
    handleMigrationResult(request);
    return;
  }

  // 기존 다운로드 트리거 (getImage 메시지)
  if (request.message === "getImage") {
    chrome.storage.local.get(
      DOWNLOAD_SETTING_KEYS,
      function (str) {
        if (str.txtBasePath == undefined) {
          const version = browser.runtime.getManifest().version;
          const message = browser.i18n.getMessage("alert_first_run", [version]);
          alert(message);
          return chrome.runtime.sendMessage({ type: "set" });
        } else {
          main(str, request.force === true);
        }
      }
    );
  }
});


// === 작가 한 명의 기록 지우기 ===
// 확인창에 작가 이름과 게시글 기록 수(creator-status)를 보여 주고, 확인하면 백그라운드에 삭제를 요청함
// 삭제는 비동기라 백그라운드가 결과를 clear-creator-records-result 메시지로 따로 보내 줌 (handleClearCreatorResult)
let clearCreatorRequestId = null; // 결과를 기다리는 요청 (같은 탭에서 하나만)

async function askClearCreatorRecords() {
  const page = parsePagePath();
  if (!page) return;
  const key = `${page.service}/${page.userID}`;
  let count = 0;
  try {
    const result = await browser.runtime.sendMessage({ type: 'creator-status', keys: [key] });
    const stats = result && result[key];
    if (stats) count = stats.complete + stats.partial + stats.failed;
  } catch (error) {
    console.warn('creator-status failed', error);
  }
  let name = key;
  try {
    const userName = await fetchUserName(page.service, page.userID, null);
    if (userName) name = `${userName} (${key})`;
  } catch (error) {
    // 이름을 못 가져오면 키만 보여 줌
  }
  if (!confirm(chrome.i18n.getMessage('confirm_clear_creator', [name, String(count)]))) return;
  clearCreatorRequestId = `${Date.now()}_${Math.random()}`;
  chrome.runtime.sendMessage({ type: 'clear-creator-records', key: key, requestId: clearCreatorRequestId });
}

function handleClearCreatorResult(result) {
  if (result.requestId !== clearCreatorRequestId) return;
  clearCreatorRequestId = null;
  if (!result.ok) {
    showToast('❌ ' + chrome.i18n.getMessage('notify_clear_creator_failed'), '', '', 'error');
    return;
  }
  showToast(
    '🗑️ ' + chrome.i18n.getMessage('notify_clear_creator_done', [result.key, String(result.posts), String(result.files)]),
    '', '', 'success'
  );
}

// === 기록 이전 (예전 형식 파일 기록 → 새 형식) ===
// 설정 페이지의 "기록 이전" 버튼을 누르면 백그라운드가 사이트 탭(없으면 새 탭)에 { message: 'migrateRecords' }를 보냄
// 게시글 기록(p:)이 있는 게시글마다 API로 게시글 정보를 받아, 지금 설정으로 실제 다운로드와 같은 저장 경로를 만들고
// (보내지 않음. planPostFiles) 경로와 새 형식 키를 백그라운드에 보냄. 일치 확인과 기록 쓰기는 백그라운드가 함 (event_page.js "기록 이전")
// 커서(MIGRATION_CURSOR_KEY)는 백그라운드가 저장하므로 탭을 새로고침하거나 취소해도 다음에 이어서 함
const MIGRATION_POST_GAP = 300; // 게시글 사이 간격 (ms). 429는 apiGet이 기다렸다가 다시 요청함
const MIGRATION_MAX_FAILURES = 5; // 404가 아닌 오류로 이만큼 연속 실패하면 멈춤 (사이트가 응답하지 않는 경우. 다음에 이어서 함)
// 진행 중인 기록 이전. 없으면 null. { abort, progress, processed, total, matched }
let migrationRun = null;
let migrationResultToast = null; // 끝난 뒤 결과(migration-result)를 기다리는 진행 알림

// 설정을 읽는 키 (다운로드 트리거 getImage와 같음)
const DOWNLOAD_SETTING_KEYS = ["cbDlText", "cbDlImages", "cbDlAttachments", "txtBasePath", "txtTextPath", "txtImagesPath", "txtAttachmentsPath", "txtThumbnailText", "cbRemoveDupByUrl", "cbSkipKemonoOrigin", "cbSkipPreviewOnly", "txtNotificationFormat", "txtExcludeKeywords", "selSkipDownloaded"];

function renderMigrationProgress(run) {
  if (migrationRun !== run || run.abort.signal.aborted) return;
  run.progress.update(chrome.i18n.getMessage('notify_migration_progress', [String(run.processed), String(run.total), String(run.matched)]));
}

function cancelMigrationRun(run) {
  if (run.abort.signal.aborted) return;
  debugLog('기록 이전 취소 요청');
  run.abort.abort();
  run.progress.update(chrome.i18n.getMessage('notify_creator_cancelling'), false);
}

// 게시글 하나의 저장 경로 목록 (실제 다운로드와 같은 규칙. downloadPost 참고)
function migrationFiles(settings, post) {
  const { skipWholePost } = postSkipInfo(settings, post);
  const plan = planPostFiles({ settings, post }, skipWholePost);
  const files = plan.files.map((file) => ({ path: file.filename, recordKey: file.recordKey }));
  if (plan.text) files.unshift({ path: plan.text.filename, recordKey: plan.text.recordKey });
  return files;
}

async function runMigration() {
  if (migrationRun) return; // 이미 이 탭에서 진행 중
  const run = { abort: new AbortController(), progress: null, processed: 0, total: 0, matched: 0 };
  migrationRun = run;
  if (migrationResultToast) {
    migrationResultToast.remove();
    migrationResultToast = null;
  }
  run.progress = showProgressToast(chrome.i18n.getMessage('notify_migration_starting'), () => cancelMigrationRun(run));
  let completed = false;
  let stopError = null;
  let failedBefore = 0; // 아직 백그라운드에 알리지 않은 실패한 게시글 수 (다음 게시글과 함께 알림)
  let begun = false;
  try {
    const stored = await browser.storage.local.get([...DOWNLOAD_SETTING_KEYS, MIGRATION_CURSOR_KEY, MIGRATION_STATUS_KEY]);
    // 설정을 저장한 적이 없는 항목은 기본값 (실제 다운로드와 같은 경로가 나오도록)
    const settings = buildSettings(Object.assign({}, DEFAULT_SETTINGS, stored));
    const cursor = typeof stored[MIGRATION_CURSOR_KEY] === 'string' ? stored[MIGRATION_CURSOR_KEY] : '';
    const begin = await browser.runtime.sendMessage({ type: 'migration-begin', cursor: cursor, previous: stored[MIGRATION_STATUS_KEY] || null });
    if (begin && begin.busy) {
      // 다른 탭에서 진행 중
      run.progress.remove();
      migrationRun = null;
      showToast('ℹ️ ' + chrome.i18n.getMessage('notify_migration_busy'), '', '', 'warning');
      return;
    }
    if (!begin || !Array.isArray(begin.postKeys)) throw new Error('migration-begin failed');
    begun = true;
    run.total = begin.postKeys.length;
    run.processed = begin.processed || 0;
    run.matched = begin.matched || 0;
    const postKeys = cursor ? begin.postKeys.filter((postKey) => postKey > cursor) : begin.postKeys;
    debugLog(`기록 이전: 게시글 ${postKeys.length}개 남음 (전체 ${run.total}개)`);
    renderMigrationProgress(run);

    let failures = 0;
    for (const postKey of postKeys) {
      if (run.abort.signal.aborted) break;
      const parts = postKey.split('/');
      let post = null;
      let notFound = parts.length !== 3; // 형식이 맞지 않는 키는 찾을 수 없는 게시글로 셈
      let lastError = null;
      for (let attempt = 0; !notFound; attempt++) {
        try {
          post = await fetchPostData(parts[0], parts[1], parts[2], run.abort.signal, settings);
          break;
        } catch (error) {
          if (error instanceof CancelledError) throw error;
          if (error instanceof PostNotFoundError) {
            notFound = true; // 사이트에서 지워진 게시글은 건너뜀
            break;
          }
          lastError = error;
          if (attempt >= CREATOR_POST_RETRY) break;
          await sleep(CREATOR_POST_RETRY_WAIT, run.abort.signal);
        }
      }
      if (!post && !notFound) {
        console.warn('migration: post fetch failed', postKey, lastError);
        failures++;
        failedBefore++;
        if (failures >= MIGRATION_MAX_FAILURES) {
          stopError = String((lastError && lastError.message) || lastError);
          break;
        }
        await sleep(MIGRATION_POST_GAP, run.abort.signal);
        continue;
      }
      failures = 0;
      chrome.runtime.sendMessage({
        type: 'migration-files',
        postKey: postKey,
        files: post ? migrationFiles(settings, post) : [],
        notFound: notFound,
        failedBefore: failedBefore,
      });
      failedBefore = 0;
      run.processed++;
      renderMigrationProgress(run);
      await sleep(MIGRATION_POST_GAP, run.abort.signal);
    }
    completed = !run.abort.signal.aborted && !stopError;
  } catch (error) {
    if (!(error instanceof CancelledError)) {
      console.error('migration failed', error);
      stopError = String(error.message || error);
    }
  } finally {
    if (migrationRun === run) {
      migrationRun = null;
      if (begun) {
        // 결과는 백그라운드가 남은 게시글을 다 처리한 뒤 migration-result로 보냄 (handleMigrationResult)
        chrome.runtime.sendMessage({ type: 'migration-end', completed: completed, error: stopError, failedBefore: failedBefore });
        run.progress.update(chrome.i18n.getMessage('notify_migration_finishing'), false);
        migrationResultToast = run.progress;
      } else {
        run.progress.remove();
        if (stopError) showToast('❌ ' + chrome.i18n.getMessage('notify_migration_failed_title'), stopError, '', 'error');
      }
    }
  }
}

function handleMigrationProgress(progress) {
  const run = migrationRun;
  if (!run) return;
  run.matched = Number(progress.matched) || 0;
  run.total = Number(progress.total) || run.total;
  renderMigrationProgress(run);
}

function handleMigrationResult(result) {
  if (migrationResultToast) {
    migrationResultToast.remove();
    migrationResultToast = null;
  }
  const stats = chrome.i18n.getMessage('notify_migration_stats', [
    String(result.processed), String(result.total), String(result.matched), String(result.converted),
    String(result.removedLegacy), String(result.notFound), String(result.failedPosts),
  ]);
  if (result.state === 'done') {
    showToast('✅ ' + chrome.i18n.getMessage('notify_migration_done_title'), '', stats, 'success', '', true);
  } else if (result.state === 'cancelled') {
    showToast('⏹️ ' + chrome.i18n.getMessage('notify_migration_cancelled_title'), chrome.i18n.getMessage('notify_migration_resume_hint'), stats, 'warning', '', true);
  } else {
    showToast('⚠️ ' + chrome.i18n.getMessage('notify_migration_paused_title'), [result.error || '', chrome.i18n.getMessage('notify_migration_resume_hint')].filter(Boolean).join('\n'), stats, 'error', '', true);
  }
}

// === 토스트 알림 시스템 ===
function createToastContainer() {
  let container = document.getElementById('kd-toast-container');
  if (!container) {
    container = document.createElement('div');
    container.id = 'kd-toast-container';
  }
  // 사이트가 페이지 이동 중 body/head를 다시 그리면서 컨테이너나 스타일을 지울 수 있음.
  // 스타일이 <head>에서만 지워지면 알림이 스타일 없이 화면 오른쪽에 붙어 나오므로,
  // 스타일을 컨테이너 안에 함께 넣고 호출할 때마다 둘 다 있는지 확인함.
  // 확장을 업데이트해도 새로고침 전까지는 예전 버전이 만든 스타일이 남아 있으므로 버전(data-kd-version)이 다르면 바꿈
  // 스타일은 없거나 버전이 다를 때만 새로 만듦 (알림마다 CSS 전체를 만들고 비교하지 않도록)
  const oldStyle = container.querySelector('#kd-toast-style');
  if (!oldStyle) {
    container.prepend(createToastStyle());
  } else if (oldStyle.getAttribute('data-kd-version') !== TOAST_STYLE_VERSION) {
    oldStyle.replaceWith(createToastStyle());
  }
  if (!container.isConnected) {
    document.body.appendChild(container);
  }
  return container;
}

// 알림 스타일. 알림을 띄울 때마다 만들지 않도록 문자열로 한 번만 둠
const TOAST_STYLE_CSS = `
    #kd-toast-container {
      position: fixed;
      bottom: 20px;
      right: 20px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column-reverse;
      gap: 10px;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
    }
    .kd-toast {
      min-width: 300px;
      max-width: 420px;
      padding: 14px 18px;
      border-radius: 12px;
      color: #fff;
      font-size: 13px;
      line-height: 1.5;
      pointer-events: auto;
      box-shadow: 0 8px 32px rgba(0, 0, 0, 0.25), 0 2px 8px rgba(0, 0, 0, 0.15);
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      animation: kd-slide-in 0.4s cubic-bezier(0.21, 1.02, 0.73, 1) forwards;
      cursor: default;
      overflow: hidden;
      position: relative;
    }
    .kd-toast.kd-closable {
      padding-right: 36px;
    }
    .kd-toast-close {
      all: unset;
      position: absolute;
      top: 10px;
      right: 12px;
      width: 16px;
      height: 16px;
      color: #fff;
      font-size: 18px;
      font-weight: 400;
      line-height: 16px;
      text-align: center;
      opacity: 0.75;
      cursor: pointer;
      transition: opacity 0.15s ease, transform 0.15s ease;
    }
    .kd-toast-close:hover {
      opacity: 1;
      transform: scale(1.15);
    }
    .kd-toast-close:focus-visible {
      opacity: 1;
      outline: 1px solid rgba(255, 255, 255, 0.7);
      outline-offset: 2px;
      border-radius: 3px;
    }
    .kd-toast.kd-success {
      background: linear-gradient(135deg, rgba(40, 167, 69, 0.93), rgba(28, 120, 50, 0.93));
      border: 1px solid rgba(255, 255, 255, 0.12);
    }
    .kd-toast.kd-warning {
      background: linear-gradient(135deg, rgba(255, 152, 0, 0.93), rgba(220, 120, 0, 0.93));
      border: 1px solid rgba(255, 255, 255, 0.12);
    }
    .kd-toast.kd-error {
      background: linear-gradient(135deg, rgba(220, 53, 69, 0.93), rgba(170, 40, 52, 0.93));
      border: 1px solid rgba(255, 255, 255, 0.12);
    }
    .kd-toast.kd-progress {
      background: linear-gradient(135deg, rgba(52, 58, 64, 0.93), rgba(33, 37, 41, 0.93));
      border: 1px solid rgba(255, 255, 255, 0.12);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .kd-toast-button {
      flex-shrink: 0;
      padding: 4px 12px;
      border: 1px solid rgba(255, 255, 255, 0.4);
      border-radius: 6px;
      background: transparent;
      color: #fff;
      font-size: 12px;
      cursor: pointer;
    }
    .kd-toast-button:disabled {
      opacity: 0.5;
      cursor: default;
    }
    .kd-toast.kd-progress .kd-toast-title {
      margin-bottom: 0;
      white-space: pre-line;
    }
    .kd-toast-title {
      font-weight: 700;
      font-size: 14px;
      margin-bottom: 4px;
      letter-spacing: -0.01em;
    }
    .kd-toast-body {
      opacity: 0.92;
      font-size: 12.5px;
      word-break: break-word;
      white-space: pre-line;
    }
    .kd-toast-stats {
      opacity: 0.75;
      font-size: 11px;
      margin-top: 6px;
    }
    .kd-toast-hint {
      opacity: 0.85;
      font-size: 11px;
      line-height: 1.45;
      margin-top: 8px;
      padding-top: 6px;
      border-top: 1px solid rgba(255, 255, 255, 0.25);
    }
    .kd-toast.kd-fade-out {
      animation: kd-fade-out 0.5s ease forwards !important;
    }
    @keyframes kd-slide-in {
      from {
        opacity: 0;
        transform: translateY(30px) scale(0.96);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }
    @keyframes kd-fade-out {
      from {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
      to {
        opacity: 0;
        transform: translateY(-10px) scale(0.96);
      }
    }
  `;
// 스타일 내용이 바뀌면 값도 바뀌도록 CSS에서 만든 짧은 해시를 버전으로 씀 (<style data-kd-version>에 기록)
const TOAST_STYLE_VERSION = (() => {
  let hash = 5381;
  for (let i = 0; i < TOAST_STYLE_CSS.length; i++) hash = (hash * 33 + TOAST_STYLE_CSS.charCodeAt(i)) >>> 0;
  return hash.toString(36);
})();

function createToastStyle() {
  const style = document.createElement('style');
  style.id = 'kd-toast-style';
  style.setAttribute('data-kd-version', TOAST_STYLE_VERSION);
  style.textContent = TOAST_STYLE_CSS;
  return style;
}

// hint: 맨 아래에 작게 붙는 안내 문구. 있으면 읽을 시간을 주기 위해 더 오래 표시
// sticky: 다운로드 결과처럼 사용자가 닫기(×)를 누를 때까지 남겨 둘 알림. 아니면 몇 초 뒤 사라짐
function showToast(title, body, stats, type, hint = '', sticky = false) {
  const container = createToastContainer();

  const toast = document.createElement('div');
  toast.className = `kd-toast kd-${type} kd-closable`;
  // 게시글 제목 등이 HTML로 해석되지 않도록 textContent로 삽입 (빈 줄은 생략)
  for (const [className, text] of [['kd-toast-title', title], ['kd-toast-body', body], ['kd-toast-stats', stats], ['kd-toast-hint', hint]]) {
    if (!text) continue;
    const line = document.createElement('div');
    line.className = className;
    line.textContent = text;
    toast.appendChild(line);
  }

  // 하단에서 상단으로 올라오는 스택형 (오래된 게 위로)
  container.appendChild(toast);

  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    toast.classList.add('kd-fade-out');
    toast.addEventListener('animationend', (e) => {
      if (e.animationName === 'kd-fade-out') toast.remove();
    });
  };

  const closeButton = document.createElement('button');
  closeButton.className = 'kd-toast-close';
  closeButton.textContent = '×';
  closeButton.title = chrome.i18n.getMessage('button_close');
  closeButton.setAttribute('aria-label', closeButton.title);
  closeButton.addEventListener('click', close);
  toast.appendChild(closeButton);

  if (sticky) return;

  // 5초 후 페이드 아웃
  const scheduleFadeOut = () => setTimeout(close, hint ? 12000 : 5000);

  // 다른 탭을 보고 있는 동안 완료되면 보지도 못하고 사라지므로, 탭으로 돌아온 뒤부터 5초를 셈
  if (document.hidden) {
    document.addEventListener('visibilitychange', function onVisible() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', onVisible);
      scheduleFadeOut();
    });
  } else {
    scheduleFadeOut();
  }
}

// 작가 일괄 다운로드 진행 상황을 보여주는, 사라지지 않는 토스트. onCancel이 있으면 취소 버튼 표시
function showProgressToast(text, onCancel) {
  const container = createToastContainer();

  const toast = document.createElement('div');
  toast.className = 'kd-toast kd-progress';
  const line = document.createElement('div');
  line.className = 'kd-toast-title';
  toast.appendChild(line);

  let button = null;
  if (onCancel) {
    button = document.createElement('button');
    button.className = 'kd-toast-button';
    button.textContent = chrome.i18n.getMessage('button_cancel');
    button.addEventListener('click', () => {
      button.disabled = true;
      onCancel();
    });
    toast.appendChild(button);
  }
  container.appendChild(toast);

  const update = (newText, cancellable = true) => {
    // 사이트 안에서 페이지를 옮기면 화면이 다시 그려지면서 알림이 빠질 수 있으므로 다시 붙임
    if (!toast.isConnected) createToastContainer().appendChild(toast);
    line.textContent = newText;
    if (button && !cancellable) button.remove();
  };
  update(text);
  return { update, remove: () => toast.remove() };
}

// === 게시글 하나 다운로드 진행 표시 ===
// batchId → { progress, timer, cancelling }. 결과(batch-result)가 오면 지우고 결과 알림을 띄움
const postProgressToasts = new Map();
// 진행 상황은 백그라운드가 batch-progress로 밀어 주므로(handleBatchProgress), 이 확인은 안전장치:
// 놓친 푸시 보정, 쉬는 시간(paused) 카운트다운, 잃어버린 배치 감지 (LOST_BATCH_POLLS 참고)
const POST_PROGRESS_INTERVAL = 5000;

function startPostProgress(batchId) {
  const entry = { progress: null, timer: null, cancelling: false };
  entry.progress = showProgressToast(chrome.i18n.getMessage('notify_post_progress', ['0', '0']), () => {
    entry.cancelling = true;
    entry.progress.update(chrome.i18n.getMessage('notify_creator_cancelling'), false);
    debugLog(`게시글 다운로드 취소 요청: ${batchId}`);
    chrome.runtime.sendMessage({ type: 'cancel-batches', batchIds: [batchId] });
    refreshPostProgress(batchId);
  });
  entry.timer = setInterval(() => refreshPostProgress(batchId), POST_PROGRESS_INTERVAL);
  postProgressToasts.set(batchId, entry);
}

async function refreshPostProgress(batchId) {
  const status = await getBatchStatus([batchId]);
  const entry = postProgressToasts.get(batchId);
  if (!status || !entry) return; // 그사이 끝남
  if (findLostBatches([batchId], status).length > 0) {
    // 백그라운드가 배치를 잃어버려 결과가 오지 않음 → 진행 표시를 멈춤
    debugLog(`백그라운드에서 사라진 배치 ${batchId}: 진행 표시를 멈춤`);
    stopPostProgress(batchId);
    revokeTextBlobUrl(batchId);
    return;
  }
  renderPostProgress(entry, status);
}

// 진행 알림 문구를 그림. batch-status 응답(refreshPostProgress)과 batch-progress 푸시(handleBatchProgress)가 함께 씀
// status: { total, done, remaining, retrying, waitingTurn, paused }
function renderPostProgress(entry, status) {
  if (entry.cancelling) {
    entry.progress.update(cancellingText(status), false);
    return;
  }
  let text = chrome.i18n.getMessage('notify_post_progress', [status.done.toString(), status.total.toString()]);
  if (status.retrying > 0) text += '\n' + chrome.i18n.getMessage('notify_post_retrying', [status.retrying.toString()]);
  // 멈춰 있는 이유: 서버 과부하로 쉬는 중 / 받는 파일 없이 모두 차례를 기다리는 중
  if (status.paused > 0) {
    text += '\n' + chrome.i18n.getMessage('notify_status_paused', [Math.ceil(status.paused / 1000).toString()]);
  } else if (status.waitingTurn) {
    text += '\n' + chrome.i18n.getMessage('notify_status_waiting_turn');
  }
  entry.progress.update(text);
}

// 백그라운드가 밀어 준 진행 상황 (event_page.js의 batch-progress). 확인 반복을 기다리지 않고 바로 반영
function handleBatchProgress(progress) {
  const batchId = progress.batchId;
  const run = creatorRun;
  if (run && run.pendingBatchIds.has(batchId)) {
    // 작가 일괄 다운로드의 배치: 합산용으로 보관하고, 완료 대기 / 취소 중일 때만 알림을 갱신
    unknownBatchPolls.delete(batchId); // 백그라운드에 있다는 뜻이므로 잃어버림 횟수 초기화
    run.batchProgress.set(batchId, progress);
    if (run.cancelled) renderCreatorCancelStatus(run);
    else if (run.dispatchDone) renderCreatorWaitStatus(run);
    return;
  }
  const entry = postProgressToasts.get(batchId);
  if (!entry) return; // 이미 끝났거나 이 탭이 시작한 배치가 아님
  unknownBatchPolls.delete(batchId);
  renderPostProgress(entry, progress);
}

function stopPostProgress(batchId) {
  const entry = postProgressToasts.get(batchId);
  if (!entry) return;
  clearInterval(entry.timer);
  entry.progress.remove();
  postProgressToasts.delete(batchId);
  unknownBatchPolls.delete(batchId);
}

function handleBatchResult(result) {
  // 작가 일괄 다운로드에 속한 배치면 결과만 모으고, 실패가 있을 때만 해당 게시글 알림을 띄움
  const cancelled = result.cancelled || 0;
  // 배치가 끝났으므로 본문 텍스트 파일의 Blob URL은 더 필요 없음
  revokeTextBlobUrl(result.batchId);
  unknownBatchPolls.delete(result.batchId);
  if (creatorRun && creatorRun.pendingBatchIds.has(result.batchId)) {
    creatorRun.pendingBatchIds.delete(result.batchId);
    creatorRun.batchProgress.delete(result.batchId);
    creatorRun.files += result.total - cancelled;
    creatorRun.filesFailed += result.failed;
    creatorRun.filesCancelled += cancelled;
    debugLog(`배치 결과 ${result.batchId}: 성공 ${result.success}, 실패 ${result.failed}, 취소 ${cancelled} (남은 배치 ${creatorRun.pendingBatchIds.size}개)`);
    if (result.failed > 0) {
      // batchId는 "유저ID_게시글ID_시간"
      const postUrl = creatorRun.postUrl(result.batchId.split('_').slice(-2)[0]);
      creatorRun.failedPosts.push(postUrl);
      debugLog(`실패한 파일 (${postUrl}):` + (result.failedItems || []).map((item) => `\n  ${item.filename} (${item.error})`).join(''));
    }
    // 서버 문제 안내는 마지막 요약에 한 번만. 게시글마다 남겨 두면 쌓이므로 이 알림은 저절로 사라짐
    if (result.failed > 0) showBatchResultToast(result, false, false);
    finishCreatorRunIfDone();
    return;
  }
  stopPostProgress(result.batchId);
  if (cancelled > 0) {
    // 진행 알림에서 취소함
    showToast(
      '⏹️ ' + chrome.i18n.getMessage('notify_batch_cancelled_title'),
      result.notificationText || '',
      chrome.i18n.getMessage('notify_batch_stats_cancelled', [result.success.toString(), result.total.toString(), cancelled.toString()]),
      'warning',
      '',
      true
    );
    return;
  }
  showBatchResultToast(result);
}

// withHint: 실패했을 때 "사이트 서버 문제일 수 있음" 안내를 붙일지
// sticky: 게시글 하나를 받은 결과는 사용자가 닫을 때까지 남겨 둠
function showBatchResultToast(result, withHint = true, sticky = true) {
  // 다운로드 시작 시점에 만들어 둔 알림 문구 사용 (main 참고)
  const notificationText = result.notificationText || '';
  const hint = withHint ? chrome.i18n.getMessage('notify_server_issue_hint') : '';

  if (result.total === 0) {
    // 다운로드할 파일 없음
    showToast(
      'ℹ️ ' + chrome.i18n.getMessage('notify_batch_empty_title'),
      notificationText,
      '',
      'warning',
      '',
      sticky
    );
  } else if (result.failed === 0) {
    // 모두 성공
    showToast(
      '✅ ' + chrome.i18n.getMessage('notify_batch_complete_title'),
      notificationText,
      chrome.i18n.getMessage('notify_batch_stats_success', [result.total.toString()]),
      'success',
      '',
      sticky
    );
  } else if (result.success > 0) {
    // 일부 실패
    showToast(
      '⚠️ ' + chrome.i18n.getMessage('notify_batch_partial_fail_title'),
      notificationText,
      chrome.i18n.getMessage('notify_batch_stats_partial', [result.success.toString(), result.total.toString(), result.failed.toString()]),
      'warning',
      hint,
      sticky
    );
  } else {
    // 전부 실패
    showToast(
      '❌ ' + chrome.i18n.getMessage('notify_batch_failed_title'),
      notificationText,
      chrome.i18n.getMessage('notify_batch_stats_partial', [result.success.toString(), result.total.toString(), result.failed.toString()]),
      'error',
      hint,
      sticky
    );
  }
}


// === 다운로드 기록 표시 ===
// 게시글별 다운로드 결과(event_page.js의 "p:<service/user/post>" 항목)를 페이지에 표시
//   작가 페이지: 각 카드 오른쪽 아래에 ✓ / ⚠ / ✕
//   게시글 페이지: 제목 옆에 상태와 날짜
// 기록 전체가 아니라 지금 화면에 보이는 게시글의 기록만 읽음
// (기록 키 앞부분 POST_RECORD_PREFIX는 shared.js)
const STATUS_ICONS = { complete: '✓', partial: '⚠', failed: '✕' };
const downloadedPosts = {}; // 읽어 온 기록 { "service/user/post": { status, time } }
const requestedPostKeys = new Set(); // 이미 읽었거나 읽는 중인 게시글
let renderStatusTimer = null;

function postStatusText(record) {
  const date = new Date(record.time || 0).toLocaleString();
  return `${chrome.i18n.getMessage('status_post_' + record.status)} · ${date}`;
}

// 카드에 data-* 가 없으면 링크 주소에서 읽음
function getCardPostKey(card) {
  if (card.dataset.service && card.dataset.user && card.dataset.id) {
    return `${card.dataset.service}/${card.dataset.user}/${card.dataset.id}`;
  }
  const link = card.querySelector('a[href*="/post/"]');
  const match = link && link.getAttribute('href').match(/\/([^/]+)\/user\/([^/]+)\/post\/([a-zA-Z0-9-]+)/);
  return match ? `${match[1]}/${match[2]}/${match[3]}` : null;
}

// 배지를 붙이거나 고치거나 뗌. 바뀐 게 없으면 DOM을 건드리지 않음 (MutationObserver가 다시 불리지 않도록)
function applyStatusBadge(container, record, inline) {
  let badge = container.querySelector(':scope > .kd-status-badge');
  if (!record || !STATUS_ICONS[record.status]) {
    if (badge) badge.remove();
    container.classList.remove('kd-has-status');
    return;
  }
  const className = `kd-status-badge kd-status-${record.status}${inline ? ' kd-status-inline' : ''}`;
  const title = postStatusText(record); // toLocaleString 비용이 있으니 한 번만 계산
  const text = inline ? `${STATUS_ICONS[record.status]} ${title}` : STATUS_ICONS[record.status];
  if (badge && badge.className === className && badge.textContent === text && badge.title === title) return;

  if (!badge) {
    badge = document.createElement('span');
    container.appendChild(badge);
  }
  badge.className = className;
  badge.textContent = text;
  badge.title = title;
  if (!inline) container.classList.add('kd-has-status');
}

function renderDownloadStatus() {
  ensureStatusStyle();
  const missing = [];
  const show = (container, key, inline) => {
    if (!requestedPostKeys.has(key)) missing.push(key);
    applyStatusBadge(container, downloadedPosts[key], inline);
  };

  for (const card of document.querySelectorAll('article.post-card')) {
    const key = getCardPostKey(card);
    if (key) show(card, key, false);
  }

  const page = parsePagePath();
  const title = document.querySelector('h1.post__title');
  if (page && page.pageID && title) {
    show(title, `${page.service}/${page.userID}/${page.pageID}`, true);
  }

  if (missing.length > 0) loadPostRecords(missing);
  renderCreatorStatus();
}

// 아직 읽지 않은 게시글의 기록을 읽어 와서 다시 표시
async function loadPostRecords(keys) {
  for (const key of keys) requestedPostKeys.add(key);
  const data = await browser.storage.local.get(keys.map((key) => POST_RECORD_PREFIX + key));
  for (const key of keys) {
    const record = data[POST_RECORD_PREFIX + key];
    if (record) downloadedPosts[key] = record;
  }
  renderDownloadStatus();
}

function scheduleRenderDownloadStatus() {
  clearTimeout(renderStatusTimer);
  renderStatusTimer = setTimeout(renderDownloadStatus, 200);
}

function ensureStatusStyle() {
  if (document.getElementById('kd-status-style')) return;
  const style = document.createElement('style');
  style.id = 'kd-status-style';
  style.textContent = `
    article.post-card.kd-has-status {
      position: relative;
    }
    .kd-status-badge {
      position: absolute;
      right: 6px;
      bottom: 6px;
      z-index: 2;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      font-weight: bold;
      line-height: 1;
      color: #fff;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.5);
      pointer-events: auto;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
    }
    .kd-status-badge.kd-status-inline {
      position: static;
      display: inline-flex;
      width: auto;
      height: auto;
      margin-left: 10px;
      padding: 3px 10px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: normal;
      vertical-align: middle;
      box-shadow: none;
    }
    .kd-status-complete { background: #2e9e5b; }
    .kd-status-partial { background: #d68a00; }
    .kd-status-failed { background: #d64545; }
    .kd-has-creator-status {
      position: relative;
    }
    .kd-status-badge.kd-status-creator {
      top: 6px;
      bottom: auto;
    }
    .kd-status-badge.kd-creator-new {
      right: 32px;
      background: #2f7bd9;
      font-size: 11px;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}


// === 작가 목록의 다운로드 상태 표시 ===
// 작가들을 보여 주는 화면(작가 목록, 검색 결과, 즐겨찾기 등)에서 다운로드한 적이 있는 작가 카드 오른쪽 위에 표시
//   상태 아이콘: 모든 게시글을 완전히 받았으면 ✓, 일부 실패한 게시글만 있으면 ⚠, 실패한 게시글이 있으면 ✕ (shared.js의 creatorOverallStatus)
//     완료 / 일부 실패 / 실패 개수와 마지막 다운로드 시각은 툴팁(title)에 표시
//   새 게시글 아이콘(●): 마지막 다운로드 뒤에 올라온 새 게시글이 있으면 상태 아이콘 왼쪽에 표시 (툴팁에 개수)
//     작가 목록 첫 페이지(50개)를 요청해 셈 (shared.js의 countNewPosts). 기록이 있는 작가만, 동시에 NEW_POST_CHECK_CONCURRENCY개까지
//     결과는 이 탭에 두고, 백그라운드에도 보내 c: 기록(newCheck)에 저장함. NEW_POST_CHECK_TTL(6시간)보다 젊은 결과는 다시 요청하지 않음
//     (결과는 마지막 다운로드 뒤에 시작했고 지금과 같은 제외 단어로 센 경우만 씀)
//     제외 단어(작가별 단어, 없으면 공용 txtExcludeKeywords)에 걸리는 게시글은 새 글로 세지 않음
// 작가별 개수는 백그라운드(event_page.js의 creatorStats)가 p: 기록에서 세어 둔 것을 creator-status 메시지 한 번으로 물어봄
//
// 작가 카드를 찾는 규칙 (실제 사이트 DOM을 직접 확인하지 못해 추측한 규칙이므로, 고칠 때는 아래 선택자만 바꾸면 되도록 모아 둠)
//   1. 주소가 같은 사이트의 /{service}/user/{id} 인 링크만 봄 (/post/... 게시글 링크, 다른 사이트 링크는 제외)
//   2. exclude 안의 링크는 무시 (사이트 머리글 / 메뉴, 작가 페이지의 작가 머리글)
//   3. card에 맞는 링크(a.user-card 등)는 카드로 보고 표시
//   4. container(카드 목록의 항목) 안의 링크는 media 요소(이미지, 블록 요소 등)를 감쌀 때만 표시.
//      글자만 감싼 작은 링크(게시글 카드 안의 작가 이름 등)는 표시하지 않음
//   5. 같은 container 안에 같은 작가 링크가 여럿이면 처음 것에만 표시
const CREATOR_CARD_SELECTORS = Object.freeze({
  card: 'a[class*="user-card"]',
  container: '[class*="user-card"], article, .card-list__items > *, .card-list li',
  exclude: 'header, nav, .user-header, #kd-toast-container',
  media: 'img, picture, svg, video, canvas, div, [style*="background"]',
});
const CREATOR_LINK_PATTERN = /^\/([^/]+)\/user\/([^/?#]+)\/?$/;
const NEW_POST_CHECK_CONCURRENCY = 2; // 동시에 보내는 새 게시글 확인 요청 수
const NEW_POST_CHECK_FAIL_TTL = 60 * 1000; // 확인에 실패한 작가는 이 시간 동안 다시 요청하지 않음
const NEW_POST_RECHECK_GAP = 2 * 60 * 1000; // 같은 작가를 다시 확인하기까지의 최소 간격 (그 작가를 받는 중이면 게시글마다 기록이 바뀌므로)
const NEW_POST_ICON = '●';

// "service/user" → { complete, partial, failed, lastTime, excludeKeywords?, newCheck? } (기록이 없으면 null). 지금 화면(주소)에서 받은 것만 둠
const creatorStatusCache = new Map();
const requestedCreatorKeys = new Set(); // 백그라운드에 물어보는 중인 작가
let creatorStatusPage = location.pathname + location.search; // creatorStatusCache를 만든 화면
let creatorStatusGeneration = 0; // 기록이 바뀌거나 화면이 바뀔 때마다 늘림 (그 전에 보낸 요청의 응답은 버림)
// 새 게시글 확인 결과 "service/user" → { loading: true, startedAt } | { time, count, words, startedAt } | { failedAt, startedAt }
// time: 확인을 시작한 시각 (이보다 뒤에 다운로드 기록이 생기면 결과를 버림), words: 셀 때 쓴 제외 단어. 탭을 닫을 때까지 유지
const newPostChecks = new Map();
const newPostCheckQueue = []; // 확인할 차례를 기다리는 작가 { key, lastTime, words }
let activeNewPostChecks = 0;
let newPostRecheckTimer = null;
// 공용 제외 단어 (작가별 단어가 없는 작가의 새 게시글 확인에 씀). storage.onChanged로 갱신
let globalExcludeKeywords = '';
browser.storage.local.get(['txtExcludeKeywords']).then((data) => {
  if (data && typeof data.txtExcludeKeywords === 'string' && data.txtExcludeKeywords !== globalExcludeKeywords) {
    globalExcludeKeywords = data.txtExcludeKeywords;
    scheduleRenderDownloadStatus();
  }
}, () => { });

// 링크가 작가 카드면 { key, container }, 아니면 null (규칙은 CREATOR_CARD_SELECTORS 위의 설명)
function getCreatorCard(link) {
  if (link.origin !== location.origin) return null;
  const match = link.pathname.match(CREATOR_LINK_PATTERN);
  if (!match || link.closest(CREATOR_CARD_SELECTORS.exclude)) return null;
  const container = link.closest(CREATOR_CARD_SELECTORS.container);
  if (!link.matches(CREATOR_CARD_SELECTORS.card)) {
    if (!container || !link.querySelector(CREATOR_CARD_SELECTORS.media)) return null;
  }
  return { key: `${match[1]}/${match[2]}`, container: container || link };
}

function renderCreatorStatus() {
  const page = location.pathname + location.search;
  if (page !== creatorStatusPage) {
    // 다른 화면으로 이동함 (사이트가 페이지를 새로 읽지 않고 바꾸는 경우) → 개수를 새로 물어봄
    creatorStatusPage = page;
    creatorStatusCache.clear();
    creatorStatusGeneration++;
  }
  const missing = new Set();
  const shown = new Set(); // 이번에 표시를 확인한 배지 (나머지 작가 배지는 떼어 냄)
  const seen = new Set(); // 이미 표시한 "container + 작가" (규칙 5)
  const containerIds = new Map();
  for (const link of document.querySelectorAll('a[href*="/user/"]')) {
    const card = getCreatorCard(link);
    if (!card) continue;
    if (!containerIds.has(card.container)) containerIds.set(card.container, containerIds.size);
    const seenKey = containerIds.get(card.container) + ' ' + card.key;
    if (seen.has(seenKey)) continue;
    seen.add(seenKey);
    // 개수나 확인 결과를 받는 중이면 붙어 있던 배지는 그대로 둠 (기록이 바뀌어 다시 물어볼 때 깜박이지 않도록)
    const keepOld = (selector) => {
      const old = link.querySelector(':scope > ' + selector);
      if (old) shown.add(old);
    };
    if (!creatorStatusCache.has(card.key)) {
      if (!requestedCreatorKeys.has(card.key)) missing.add(card.key);
      keepOld('.kd-creator-state'); // 아직 모름 → 응답이 오면 다시 그림
      keepOld('.kd-creator-new');
      continue;
    }
    const stats = creatorStatusCache.get(card.key);
    const status = creatorOverallStatus(stats);
    if (!status) continue;
    shown.add(applyCreatorBadge(link, stats, status));
    const check = getNewPostCheck(card.key, stats);
    if (check === undefined) keepOld('.kd-creator-new'); // 확인하는 중 → 끝나면 다시 그림
    else if (check && check.count > 0) shown.add(applyNewPostBadge(link, check.count));
  }
  for (const badge of document.querySelectorAll('.kd-status-creator')) {
    if (shown.has(badge)) continue;
    const parent = badge.parentElement;
    badge.remove();
    if (parent && !parent.querySelector(':scope > .kd-status-creator')) parent.classList.remove('kd-has-creator-status');
  }
  if (missing.size > 0) loadCreatorStatus(Array.from(missing));
}

// 화면에 보이는 작가들의 개수를 한 번의 메시지로 물어봄 (renderDownloadStatus가 이미 debounce되어 있음)
async function loadCreatorStatus(keys) {
  for (const key of keys) requestedCreatorKeys.add(key);
  const generation = creatorStatusGeneration;
  let result = null;
  try {
    result = await browser.runtime.sendMessage({ type: 'creator-status', keys: keys });
  } catch (error) {
    result = null;
  }
  for (const key of keys) requestedCreatorKeys.delete(key);
  // 실패하면 다음 DOM 변경 때 다시 물어봄 (여기서 바로 다시 그리면 실패할 때마다 계속 요청하게 됨)
  if (!result || typeof result !== 'object') return;
  // 요청한 뒤에 기록이나 화면이 바뀌었으면 응답이 오래된 것일 수 있음 → 버리고 다시 그려서 새로 물어봄
  if (generation === creatorStatusGeneration) {
    for (const key of keys) creatorStatusCache.set(key, result[key] || null);
  }
  scheduleRenderDownloadStatus();
}

// 작가 정보(이름 / 제외 단어 / 새 게시글 확인 결과)를 백그라운드에 알림 (c: 기록에 합쳐 저장. 응답 없음)
const POST_TITLE_MAX = 200;
function sendCreatorMeta(key, meta) {
  try {
    chrome.runtime.sendMessage({ type: 'creator-meta', key: key, ...meta });
  } catch (error) {
    // 확장 프로그램이 다시 불러와진 직후 등. 기록용 정보라 무시
  }
}

// 작가별 제외 단어 (c: 기록의 excludeKeywords). 정해 둔 적이 없거나 물어보지 못하면 null
async function getCreatorExcludeKeywords(key) {
  try {
    const result = await browser.runtime.sendMessage({ type: 'creator-status', keys: [key] });
    const entry = result && result[key];
    return entry && typeof entry.excludeKeywords === 'string' ? entry.excludeKeywords : null;
  } catch (error) {
    return null;
  }
}

// 확인 결과가 아직 쓸 만한지: 마지막 다운로드 뒤에 시작했고 NEW_POST_CHECK_TTL보다 젊음
function isFreshNewPostCheck(check, stats) {
  return !!check && Number.isFinite(check.time) && check.time >= (stats.lastTime || 0) && Date.now() - check.time < NEW_POST_CHECK_TTL;
}

// 작가의 새 게시글 확인 결과. { count }가 있으면 그 결과, null이면 표시하지 않음, undefined면 확인하는 중 (필요하면 요청을 시작)
function getNewPostCheck(key, stats) {
  const words = effectiveExcludeKeywords(stats.excludeKeywords, globalExcludeKeywords);
  const entry = newPostChecks.get(key);
  if (entry && entry.loading) return undefined;
  if (entry && entry.count !== undefined && entry.words === words && isFreshNewPostCheck(entry, stats)) return entry;
  // 백그라운드에 저장된 결과 (다른 탭이나 설정 페이지에서 확인한 것). 같은 제외 단어로 센 것만 씀
  const saved = stats.newCheck;
  if (saved && saved.words === words && isFreshNewPostCheck(saved, stats) && !(entry && entry.time > saved.time)) {
    const reused = { time: saved.time, count: saved.count, words: words, startedAt: entry ? entry.startedAt : 0 };
    newPostChecks.set(key, reused);
    return reused;
  }
  const now = Date.now();
  if (entry && entry.failedAt && now - entry.failedAt < NEW_POST_CHECK_FAIL_TTL) return null;
  // 방금 확인한 작가는 간격을 두고 다시 확인 (그동안은 표시하지 않음)
  const wait = entry && entry.startedAt ? NEW_POST_RECHECK_GAP - (now - entry.startedAt) : 0;
  if (wait > 0) {
    if (!newPostRecheckTimer) {
      newPostRecheckTimer = setTimeout(() => {
        newPostRecheckTimer = null;
        scheduleRenderDownloadStatus();
      }, wait + 50);
    }
    return null;
  }
  newPostChecks.set(key, { loading: true, startedAt: now });
  newPostCheckQueue.push({ key: key, lastTime: stats.lastTime || 0, words: words });
  pumpNewPostChecks();
  return undefined;
}

function pumpNewPostChecks() {
  while (activeNewPostChecks < NEW_POST_CHECK_CONCURRENCY && newPostCheckQueue.length > 0) {
    const job = newPostCheckQueue.shift();
    activeNewPostChecks++;
    runNewPostCheck(job).finally(() => {
      activeNewPostChecks--;
      pumpNewPostChecks();
      scheduleRenderDownloadStatus();
    });
  }
}

// 작가 목록 첫 페이지(최신순 50개). 목록 경로는 fetchCreatorPosts와 같은 후보 중 되는 쪽
async function fetchCreatorFirstPage(service, userID) {
  let lastError = null;
  for (const path of [`/${service}/user/${userID}/posts`, `/${service}/user/${userID}`]) {
    try {
      const posts = readCreatorPostList(await apiGet(`${path}?o=0`));
      if (posts) return posts;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('creator post list API not available');
}

async function runNewPostCheck(job) {
  const key = job.key;
  const slash = key.indexOf('/');
  const startedAt = Date.now();
  try {
    const posts = await fetchCreatorFirstPage(key.substring(0, slash), key.substring(slash + 1));
    const ids = posts.filter((post) => post && post.id !== undefined && post.id !== null).map((post) => String(post.id));
    const records = ids.length > 0 ? await browser.storage.local.get(ids.map((id) => `${POST_RECORD_PREFIX}${key}/${id}`)) : {};
    const recorded = new Set(ids.filter((id) => records[`${POST_RECORD_PREFIX}${key}/${id}`]));
    const count = countNewPosts(posts, recorded, job.lastTime, parseExcludeKeywords(job.words));
    newPostChecks.set(key, { time: startedAt, count: count, words: job.words, startedAt: startedAt });
    sendCreatorMeta(key, { newCheck: { time: startedAt, count: count, words: job.words } });
  } catch (error) {
    console.warn(`[KD] 새 게시글 확인 실패 ${key}`, error);
    newPostChecks.set(key, { failedAt: Date.now(), startedAt: startedAt });
  }
}

// 작가 링크에 상태 아이콘 배지를 붙이거나 고침. 바뀐 게 없으면 DOM을 건드리지 않음. 붙인 배지를 돌려줌
function applyCreatorBadge(link, stats, status) {
  const className = `kd-status-badge kd-status-creator kd-creator-state kd-status-${status}`;
  const text = STATUS_ICONS[status];
  const title = chrome.i18n.getMessage('status_creator_summary',
    [String(stats.complete), String(stats.partial), String(stats.failed), new Date(stats.lastTime || 0).toLocaleString()]);
  return setCreatorBadge(link, '.kd-creator-state', className, text, title);
}

// 새 게시글 아이콘 배지 (count > 0일 때만 부름)
function applyNewPostBadge(link, count) {
  const title = chrome.i18n.getMessage('status_creator_new', [formatNewPostCount(count)]);
  return setCreatorBadge(link, '.kd-creator-new', 'kd-status-badge kd-status-creator kd-creator-new', NEW_POST_ICON, title);
}

function setCreatorBadge(link, selector, className, text, title) {
  let badge = link.querySelector(':scope > ' + selector);
  if (badge && badge.className === className && badge.textContent === text && badge.title === title) return badge;
  if (!badge) {
    badge = document.createElement('span');
    link.appendChild(badge);
  }
  badge.className = className;
  badge.textContent = text;
  badge.title = title;
  link.classList.add('kd-has-creator-status');
  return badge;
}

renderDownloadStatus();

// 다운로드가 끝나 기록이 바뀌면 바로 반영 (기록 지우기 / 가져오기 포함)
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  let changed = false;
  // 공용 제외 단어가 바뀌면 그 단어를 쓰는 작가의 새 게시글 확인 결과는 다시 셈 (getNewPostCheck가 단어를 비교함)
  if (changes.txtExcludeKeywords) {
    globalExcludeKeywords = typeof changes.txtExcludeKeywords.newValue === 'string' ? changes.txtExcludeKeywords.newValue : '';
    changed = true;
  }
  for (const [storageKey, change] of Object.entries(changes)) {
    // 작가 정보(c:)가 바뀜 (제외 단어를 고침, 다른 탭 / 설정 페이지의 새 게시글 확인 등) → 그 작가를 다시 물어봄
    if (storageKey.startsWith(CREATOR_META_PREFIX)) {
      const creatorKey = storageKey.substring(CREATOR_META_PREFIX.length);
      if (creatorStatusCache.has(creatorKey) || requestedCreatorKeys.has(creatorKey)) {
        creatorStatusCache.delete(creatorKey);
        creatorStatusGeneration++;
        changed = true;
      }
      continue;
    }
    if (!storageKey.startsWith(POST_RECORD_PREFIX)) continue;
    const key = storageKey.substring(POST_RECORD_PREFIX.length);
    // 작가 목록 표시: 받아 둔 작가의 개수는 버리고 다시 물어봄 (백그라운드의 creatorStats는 이미 바뀌어 있음)
    const creatorKey = key.substring(0, key.lastIndexOf('/'));
    if (creatorStatusCache.has(creatorKey) || requestedCreatorKeys.has(creatorKey)) {
      creatorStatusCache.delete(creatorKey);
      creatorStatusGeneration++;
      changed = true;
    }
    // 이 화면에서 읽은 적 없는 게시글은 무시 (카드가 나타나면 loadPostRecords가 그때 읽음)
    if (!requestedPostKeys.has(key)) continue;
    if (change.newValue) downloadedPosts[key] = change.newValue;
    else delete downloadedPosts[key];
    changed = true;
  }
  if (changed) scheduleRenderDownloadStatus();
});

// 확장 프로그램이 직접 만든 UI(토스트, 배지, 스타일)인지 확인
// 텍스트 노드는 부모 요소로 판단. 떼어낸 텍스트 노드는 부모가 없어 false가 됨 (그 경우는 record.target으로 판단)
const OWN_UI_SELECTOR = '#kd-toast-container, .kd-status-badge, #kd-status-style';
function isOwnNode(node) {
  const el = node.nodeType === 1 ? node : node.parentElement;
  return !!el && !!el.closest(OWN_UI_SELECTOR);
}

// 확장 프로그램 UI가 아닌 노드가 추가/제거된 변경이 하나라도 있는지 확인
function hasForeignMutation(records) {
  for (const record of records) {
    if (isOwnNode(record.target)) continue;
    for (const node of record.addedNodes) if (!isOwnNode(node)) return true;
    for (const node of record.removedNodes) if (!isOwnNode(node)) return true;
  }
  return false;
}

// 페이지 이동(목록 넘기기 등)으로 카드가 새로 그려지면 다시 표시
// 토스트 갱신이나 배지 삽입처럼 확장 프로그램 자신의 DOM 변경은 무시
if (document.body) {
  new MutationObserver((records) => {
    if (hasForeignMutation(records)) scheduleRenderDownloadStatus();
  }).observe(document.body, { childList: true, subtree: true });
}

// 이 탭에서 진행 중이던 기록 이전이 있으면 (탭 새로고침 등) 이어서 함
browser.runtime.sendMessage({ type: 'migration-check' }).then((response) => {
  if (response && response.resume) runMigration();
}, () => { });
