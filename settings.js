// 설정 기본값(DEFAULT_SETTINGS), 숫자 설정 읽기(parseRetryCount / parseDownloadDelay / parseMaxConcurrent),
// localizeHtmlPage, 기록 키 앞부분(FILE_/POST_RECORD_PREFIX / CREATOR_META_PREFIX)은 shared.js에 있음 (settings.html에서 먼저 불러옴)

// Settings for searching for incorrect macros.
// The list of allowed macros is stored as a regexp.
// Standard: These are macros allowed in all input fields.
// Rules: These are macros available for input fields with specific IDs.
//        They are combined with the standard list. If the value is empty,
//        only standard macros can be used for this input field.
const MACRO_CONFIG = {
  standard: 'PlatformName|UserName|UserID|Title|PageID|ImagesCount|AttsCount|N?(YYYY|YY|MM|DD|hh|mm)',
  rules: {
    'txtBasePath': '',
    'txtTextPath': '',
    'txtImagesPath': 'ImageCounter|ImageCounter#\\d+|ImageName|Thumbnail',
    'txtAttachmentsPath': 'AttCounter|AttCounter#\\d+|AttName|Thumbnail',
    'txtThumbnailText': '',
    'txtNotificationFormat': ''
  }
};

// Settings for attaching icons.
// The key is the "id" of the <label> tag. It must always start with "lbl".
// The value object contains the following data:
// containerClass: A required parameter. Contains the class name assigned to the <div> wrapper around the label and icons.
//                 It can be empty, in which case the "field-header" base class style will be applied.
// info:           If present, an information icon will be attached to the label. The value of this parameter is an entry from the localization file,
//                 the text of which will be displayed in the tooltip. The text may contain HTML tags.
// warning:        If present, a warning icon will be attached to the label. This parameter is currently only used in the <label>+<input> combination
//                 to display an error. The <input> "id" must match the <label> "id", but begin with "txt". The value of this parameter is an entry
//                 from the localization file, the text of which will be displayed in the tooltip. The text may contain HTML tags.
const tooltipRegistry = {
  "lblDlOptions": {
    containerClass: "field-header-txt"
  },
  "lblDlText": {
    info: "help_download_text",
    containerClass: "field-header-cb"
  },
  "lblDlImages": {
    info: "help_download_images",
    containerClass: "field-header-cb"
  },
  "lblDlAttachment": {
    info: "help_download_attachments",
    containerClass: "field-header-cb"
  },
  "lblRemoveDupByUrl": {
    info: "help_remove_duplicates_by_url",
    containerClass: "field-header-cb"
  },
  "lblSkipKemonoOrigin": {
    info: "help_skip_kemono_origin",
    containerClass: "field-header-cb"
  },
  "lblSkipPreviewOnly": {
    info: "help_skip_preview_only",
    containerClass: "field-header-cb"
  },
  "lblEraseDownloadList": {
    info: "help_erase_download_list",
    containerClass: "field-header-cb"
  },
  "lblBasePath": {
    info: "help_base_path",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  },
  "lblTextPath": {
    info: "help_text_path",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  },
  "lblImagesPath": {
    info: "help_images_path",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  },
  "lblAttachmentsPath": {
    info: "help_attachments_path",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  },
  "lblMacroList": {
    info: "help_macro_list",
    containerClass: "field-header-txt"
  },
  "lblRetryCount": {
    info: "help_retry_count",
    containerClass: "field-header-txt"
  },
  "lblDownloadDelay": {
    info: "help_download_delay",
    containerClass: "field-header-txt"
  },
  "lblConflictAction": {
    info: "help_conflict_action",
    containerClass: "field-header-txt"
  },
  "lblSkipDownloaded": {
    info: "help_skip_downloaded",
    containerClass: "field-header-txt"
  },
  "lblThumbnailText": {
    info: "help_thumbnail_text",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  },
  "lblNotificationFormat": {
    info: "help_notification_format",
    warning: "warning_save_problems",
    containerClass: "field-header-txt"
  }
};

function save_settings() {
  var cbDlText = document.getElementById("cbDlText").checked;
  var cbDlImages = document.getElementById("cbDlImages").checked;
  var cbDlAttachments = document.getElementById("cbDlAttachments").checked;
  var cbRemoveDupByUrl = document.getElementById("cbRemoveDupByUrl").checked;
  var cbSkipKemonoOrigin = document.getElementById("cbSkipKemonoOrigin").checked;
  var cbSkipPreviewOnly = document.getElementById("cbSkipPreviewOnly").checked;
  var cbEraseDownloadList = document.getElementById("cbEraseDownloadList").checked;
  var txtBasePath = document.getElementById("txtBasePath").value;
  var txtTextPath = document.getElementById("txtTextPath").value;
  var txtImagesPath = document.getElementById("txtImagesPath").value;
  var txtAttachmentsPath = document.getElementById("txtAttachmentsPath").value;
  var txtThumbnailText = document.getElementById("txtThumbnailText").value;
  // 백그라운드가 읽을 때와 같은 규칙(shared.js)으로 고쳐서 저장
  var numRetryCount = parseRetryCount(document.getElementById("numRetryCount").value);
  var numDownloadDelay = parseDownloadDelay(document.getElementById("numDownloadDelay").value);
  var numMaxConcurrent = parseMaxConcurrent(document.getElementById("numMaxConcurrent").value);
  var selConflictAction = document.getElementById("selConflictAction").value;
  var selSkipDownloaded = document.getElementById("selSkipDownloaded").value;
  var txtNotificationFormat = document.getElementById("txtNotificationFormat").value;

  chrome.storage.local.set(
    {
      cbDlText: cbDlText,
      cbDlImages: cbDlImages,
      cbDlAttachments: cbDlAttachments,
      cbRemoveDupByUrl: cbRemoveDupByUrl,
      cbSkipKemonoOrigin: cbSkipKemonoOrigin,
      cbSkipPreviewOnly: cbSkipPreviewOnly,
      cbEraseDownloadList: cbEraseDownloadList,
      txtBasePath: txtBasePath,
      txtTextPath: txtTextPath,
      txtImagesPath: txtImagesPath,
      txtAttachmentsPath: txtAttachmentsPath,
      txtThumbnailText: txtThumbnailText,
      numRetryCount: numRetryCount,
      numDownloadDelay: numDownloadDelay,
      numMaxConcurrent: numMaxConcurrent,
      selConflictAction: selConflictAction,
      selSkipDownloaded: selSkipDownloaded,
      txtNotificationFormat: txtNotificationFormat,
    },
    function () {
      console.log("Done: save_settings()");
    }
  );
}

function load_settings() {
  chrome.storage.local.get(
    ["cbDlText", "cbDlImages", "cbDlAttachments", "txtBasePath", "txtTextPath", "txtImagesPath", "txtAttachmentsPath", "txtThumbnailText", "cbRemoveDupByUrl", "cbSkipKemonoOrigin", "cbSkipPreviewOnly", "cbEraseDownloadList", "numRetryCount", "numDownloadDelay", "numMaxConcurrent", "selConflictAction", "selSkipDownloaded", "txtNotificationFormat"],
    function (load) {
      document.getElementById("cbDlText").checked = load.cbDlText;
      document.getElementById("cbDlImages").checked = load.cbDlImages;
      document.getElementById("cbDlAttachments").checked = load.cbDlAttachments;
      document.getElementById("cbRemoveDupByUrl").checked = load.cbRemoveDupByUrl;
      document.getElementById("cbSkipKemonoOrigin").checked = load.cbSkipKemonoOrigin ?? DEFAULT_SETTINGS.cbSkipKemonoOrigin;
      document.getElementById("cbSkipPreviewOnly").checked = load.cbSkipPreviewOnly ?? DEFAULT_SETTINGS.cbSkipPreviewOnly;
      document.getElementById("cbEraseDownloadList").checked = load.cbEraseDownloadList ?? DEFAULT_SETTINGS.cbEraseDownloadList;
      document.getElementById("txtBasePath").value = load.txtBasePath;
      document.getElementById("txtTextPath").value = load.txtTextPath;
      document.getElementById("txtImagesPath").value = load.txtImagesPath;
      document.getElementById("txtAttachmentsPath").value = load.txtAttachmentsPath;
      document.getElementById("txtThumbnailText").value = load.txtThumbnailText ?? DEFAULT_SETTINGS.txtThumbnailText;
      document.getElementById("numRetryCount").value = load.numRetryCount ?? DEFAULT_SETTINGS.numRetryCount;
      document.getElementById("numDownloadDelay").value = load.numDownloadDelay ?? DEFAULT_SETTINGS.numDownloadDelay;
      document.getElementById("numMaxConcurrent").value = parseMaxConcurrent(load.numMaxConcurrent ?? DEFAULT_SETTINGS.numMaxConcurrent);
      document.getElementById("selConflictAction").value = load.selConflictAction ?? DEFAULT_SETTINGS.selConflictAction;
      // 없어진 'history' 방식은 'record'로 보여 줌 (백그라운드도 시작할 때 'record'로 고쳐 저장함)
      document.getElementById("selSkipDownloaded").value = parseSkipMode(load.selSkipDownloaded ?? DEFAULT_SETTINGS.selSkipDownloaded);
      document.getElementById("txtNotificationFormat").value = load.txtNotificationFormat ?? DEFAULT_SETTINGS.txtNotificationFormat;
      if (load.txtBasePath == undefined) {
        initialize_settings();
        console.log("Initializing Settings");
        return null;
      }
      console.log("Done: load_settings()");
    }
  );
}

function initialize_settings() {
  // 모든 설정 요소를 shared.js의 기본값으로 채운 뒤 저장 (키 = 요소 id)
  for (const [id, value] of Object.entries(DEFAULT_SETTINGS)) {
    const elem = document.getElementById(id);
    if (elem.type === "checkbox") elem.checked = value;
    else elem.value = value;
  }
  save_settings();
  // Hide warning icons when the reset to defaults button is pressed.
  for (const [id, config] of Object.entries(tooltipRegistry)) {
    if (config.warning) {
      toggleWarning(id, false);
    }
  }
}

// Checkboxes autosave
document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
  cb.addEventListener('change', (e) => {
    chrome.storage.local.set({ [cb.id]: cb.checked });
  });
});

// Number inputs autosave
document.querySelectorAll('input[type="number"]').forEach(input => {
  input.addEventListener('change', () => {
    const val = parseInt(input.value);
    if (!isNaN(val)) {
      chrome.storage.local.set({ [input.id]: val });
    }
  });
});

// Select boxes autosave
document.querySelectorAll('select').forEach(sel => {
  sel.addEventListener('change', () => {
    chrome.storage.local.set({ [sel.id]: sel.value });
  });
});

// Save and Cancel buttons for inputs
document.querySelectorAll('input[type="text"]').forEach(input => {
  // Create div - flex 100% width
  const wrapper = document.createElement('div');
  wrapper.style.display = 'flex';
  wrapper.style.alignItems = 'center';
  wrapper.style.width = '100%';
  wrapper.style.boxSizing = 'border-box';

  input.style.flexGrow = '1'; //Input fill all free space
  input.style.marginLeft = '1px';

  // Move input in div
  input.parentNode.insertBefore(wrapper, input);
  wrapper.appendChild(input);

  // Create buttons and add it in div after input
  const btnContainer = document.createElement('span');
  btnContainer.style.display = 'flex';
  btnContainer.style.flexShrink = '0'; // Don't shrink buttons

  const btnSave = createBtn('💾', () => {
    // Before saving, the path is cleared and a notification is displayed if the path has changed.
    const rawValue = input.value;
    const cleanValue = sanitizeMacroPath(input);

    input.value = cleanValue; // The clear path is displayed in the field.

    if (rawValue !== cleanValue) {
      if (typeof browser !== 'undefined' && browser.notifications) {
        browser.notifications.create({
          "type": "basic",
          "iconUrl": "icons/icon-48.png",
          "title": chrome.i18n.getMessage("notify_path_cleaned_title"),
          "message": chrome.i18n.getMessage("notify_path_cleaned_message", [cleanValue])
        });
      } else {
        console.log(chrome.i18n.getMessage("notify_path_cleaned_message", [cleanValue]));
      }
    }

    // Macro checking. The first invalid macro is found, enclosed in [>][<], and highlighted in the input field. Saving is canceled.
    const errorPath = findFirstError(cleanValue, input.id);

    if (errorPath) {
      input.value = errorPath;

      toggleWarning(input.id, true);

      // "Bad" visual effects.
      const originalBg = input.style.backgroundColor;
      const originalShadow = input.style.boxShadow;

      input.style.transition = 'background-color 0.4s ease, box-shadow 0.4s ease';
      input.style.backgroundColor = '#f8d7da';
      input.style.boxShadow = 'inset 0 0 0 1px #dc3545';

      const startIdx = errorPath.indexOf('[>]');
      const endIdx = errorPath.indexOf('[<]') + 3;

      input.focus();
      setTimeout(() => {
        input.setSelectionRange(startIdx, endIdx);
        // NEED FIX: Scrolling the field to display the selected fragment. Other options didn't work. Need a test. Or maybe not. :-)
        const charWidth = 6;
        input.scrollLeft = startIdx * charWidth;
      }, 10);

      setTimeout(() => {
        input.style.backgroundColor = originalBg;
        input.style.boxShadow = originalShadow;
      }, 1000);

      return;
    }

    chrome.storage.local.set({ [input.id]: cleanValue }, () => {
      toggleWarning(input.id, false);

      // "Good" visual effects.
      const originalBg = input.style.backgroundColor;
      const originalShadow = input.style.boxShadow;

      input.style.transition = 'background-color 0.4s ease, box-shadow 0.4s ease';
      input.style.backgroundColor = '#d4edda';
      input.style.boxShadow = 'inset 0 0 0 1px #28a745';

      setTimeout(() => {
        input.style.backgroundColor = originalBg;
        input.style.boxShadow = originalShadow;
      }, 500);
    });
  });

  const btnReset = createBtn('↻', () => {
    toggleWarning(input.id, false);

    chrome.storage.local.get(input.id, (res) => {
      if (res[input.id] !== undefined) input.value = res[input.id];
    });
  });

  btnContainer.append(btnSave, btnReset);
  wrapper.appendChild(btnContainer);
});

function createBtn(icon, onClick) {
  const btn = document.createElement('button');
  btn.style.fontSize = '20px'; 
  btn.textContent = icon;
  btn.style.cursor = 'pointer';
  btn.style.marginLeft = '1px';
  btn.style.height = '38px';
  btn.style.width = '38px'
  btn.onclick = onClick;
  btn.style.display = 'inline-flex';
  btn.style.alignItems = 'center';
  btn.style.justifyContent = 'center';
  btn.style.cursor = 'pointer';
  btn.style.padding = '0';
  btn.style.boxSizing = 'border-box';
  return btn;
}

function sanitizeMacroPath(input) {
    const reservedNames = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

    const cleanPath = input.value
        .replace(/^[a-z]+:\/+/i, '')
        .replace(/\\/g, '/')
        .split('/')
        .filter(part => {
            const p = part.trim();
            return Boolean(p) && p !== '..' && p !== '.' && !reservedNames.test(p);
        })
        .join('/')
        .replace(/[:*?"<>|]/g, '_');

    return cleanPath || DEFAULT_SETTINGS[input.id] || 'default_filename.txt';
}

function findFirstError(path, inputId) {
  const dollarCount = (path.match(/\$/g) || []).length;
  const specificMacros = MACRO_CONFIG.rules[inputId] || '';
  const combinedPattern = specificMacros
    ? `^(${MACRO_CONFIG.standard}|${specificMacros})$`
    : `^(${MACRO_CONFIG.standard})$`;
  const macroRegex = new RegExp(combinedPattern);

  let firstErrorPath = null;

  // Find the first pair $...$ that does not pass validation.
  path.replace(/\$([^$]*)\$/g, (match, content, offset) => {
    if (firstErrorPath) return match;

    if (content === "" || !macroRegex.test(content)) {
      // The following string is formed: text_BEFORE + [>]$error$[<] + text_AFTER
      firstErrorPath = path.substring(0, offset) + `[>]${match}[<]` + path.substring(offset + match.length);
    }
    return match;
  });

  // If the macros in pairs are ok, but there is an odd number of $ signs, surround the last $ with [>][<],
  if (!firstErrorPath && dollarCount % 2 !== 0) {
    const lastDollarIdx = path.lastIndexOf('$');
    firstErrorPath = path.substring(0, lastDollarIdx) + "[>]$[<]" + path.substring(lastDollarIdx + 1);
  }
  return firstErrorPath;
}

// Listener for changes in the storage for real-time synchronization
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    for (let [key, { newValue }] of Object.entries(changes)) {
      const el = document.getElementById(key);
      if (el && el.type === 'checkbox')
        el.checked = newValue;
      if (el && el.type === 'number') {
        el.value = newValue;
      }
      if (el && el.tagName === 'SELECT' && newValue !== undefined) {
        el.value = key === 'selSkipDownloaded' ? parseSkipMode(newValue) : newValue;
      }
    }
  }
});

// Buttons for copying a macro.
document.addEventListener('DOMContentLoaded', () => {
  const buttons = document.querySelectorAll('.copy-btn');

  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      const row = btn.closest('tr');
      const textToCopy = row.cells[1].textContent.trim();

      const el = document.createElement('textarea');
      el.value = textToCopy;
      document.body.appendChild(el);
      el.select();

      try {
        document.execCommand('copy');
        const originalIcon = btn.textContent;
        btn.textContent = '✅';
        setTimeout(() => btn.textContent = originalIcon, 1000);
      } catch (err) {
        console.error('Copy failed', err);
      }

      document.body.removeChild(el);
    });
  });
});

function initTooltips() {
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;

  for (const [id, config] of Object.entries(tooltipRegistry)) {
    const label = document.getElementById(id);
    if (!label) continue;

    const container = document.createElement('div');
    container.className = `field-header ${config.containerClass || ''}`;
    label.parentNode.insertBefore(container, label);
    container.appendChild(label);

    // Adding an information icon
    if (config.info) {
      const tooltipSpan = document.createElement('span');
      tooltipSpan.className = 'custom-tooltip-wrapper';
      tooltipSpan.append(createTooltipContent('ⓘ', i18n.getMessage(config.info)));
      container.appendChild(tooltipSpan);
    }

    // Adding a warning icon
    if (config.warning) {
      const warnSpan = document.createElement('span');
      warnSpan.className = 'custom-tooltip-wrapper warning-style';
      warnSpan.id = `warning-icon-${id}`; //Create an id for the icon with a name like "warning-lblText" to manage it.
      warnSpan.style.display = 'none'; // Hide by default, we don't have errors
      warnSpan.append(createTooltipContent('⚠', i18n.getMessage(config.warning)));
      container.appendChild(warnSpan);
    }
  }
}

// 툴팁 아이콘 + 내용. innerHTML 대신 DOM으로 만들어 Firefox 애드온 검사의 "Unsafe assignment to innerHTML" 경고를 피함
function createTooltipContent(icon, message) {
  const fragment = document.createDocumentFragment();

  const iconSpan = document.createElement('span');
  iconSpan.className = 'help-icon';
  iconSpan.textContent = icon;
  fragment.appendChild(iconSpan);

  const popup = document.createElement('div');
  popup.className = 'tooltip-popup';
  appendFormattedText(popup, message);
  fragment.appendChild(popup);

  return fragment;
}

// 번역 문구에 쓰는 서식 태그(<b>, <i>, <u>, <br>, <ul>, <li>)만 살리고 나머지는 텍스트로 넣음
const ALLOWED_MESSAGE_TAGS = new Set(['B', 'I', 'U', 'BR', 'UL', 'LI']);

function appendFormattedText(target, message) {
  const doc = new DOMParser().parseFromString(message || '', 'text/html');
  const copyNodes = (from, to) => {
    for (const node of from.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) {
        to.appendChild(document.createTextNode(node.textContent));
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (ALLOWED_MESSAGE_TAGS.has(node.tagName)) {
          const el = document.createElement(node.tagName.toLowerCase());
          copyNodes(node, el);
          to.appendChild(el);
        } else {
          copyNodes(node, to); // 허용하지 않는 태그는 벗기고 안의 내용만 유지
        }
      }
    }
  };
  copyNodes(doc.body, target);
}

function toggleWarning(inputId, show) {
    const labelId = inputId.replace('txt', 'lbl');
    const warningIcon = document.getElementById(`warning-icon-${labelId}`);

    if (warningIcon) {
        warningIcon.style.display = show ? 'inline-flex' : 'none';
    }
}

document.getElementById("reset").addEventListener("click", initialize_settings);

// 받은 파일 / 게시글 기록은 항목마다 따로 저장됨 (event_page.js 참고)
//   "f:<service/user/post>/<파일 id>" = 1 (새 형식), "f:<저장 경로>" = 1 또는 "service/user/post" (예전 형식)
//   "p:<service/user/post>" = { status, time, title? }
//   "c:<service/user>" = { name?, excludeKeywords?, newCheck? }  작가 정보 (전체 삭제 때 함께 지우고, 내보내기 / 가져오기에는 넣지 않음)
// 예전 버전의 한 덩어리 기록(downloadedFiles, downloadedPosts)은 백그라운드가 옮기지만, 옮기기 전이어도 함께 읽음
// (키 앞부분 FILE_RECORD_PREFIX / POST_RECORD_PREFIX와 새 형식 확인 isFileRecordKey는 shared.js)
const LEGACY_RECORD_KEYS = ["downloadedFiles", "downloadedPosts"];

function readRecords(data) {
  const files = new Set(Array.isArray(data.downloadedFiles) ? data.downloadedFiles : []);
  const posts = Object.assign({}, data.downloadedPosts && typeof data.downloadedPosts === "object" ? data.downloadedPosts : {});
  for (const [key, value] of Object.entries(data)) {
    if (key.startsWith(FILE_RECORD_PREFIX)) files.add(key.substring(FILE_RECORD_PREFIX.length));
    else if (key.startsWith(POST_RECORD_PREFIX)) posts[key.substring(POST_RECORD_PREFIX.length)] = value;
  }
  return { files: Array.from(files), posts: posts };
}

// 기록 이전의 진행 상태(MIGRATION_STATUS_KEY / MIGRATION_CURSOR_KEY)도 기록과 함께 지움
function isRecordKey(key) {
  return key.startsWith(FILE_RECORD_PREFIX) || key.startsWith(POST_RECORD_PREFIX) || LEGACY_RECORD_KEYS.includes(key)
    || key.startsWith(CREATOR_META_PREFIX) || key === MIGRATION_STATUS_KEY || key === MIGRATION_CURSOR_KEY;
}

// 이미 받은 파일 기록 지우기 (항목을 지우면 백그라운드도 storage.onChanged로 기록을 비움)
document.getElementById("clearDownloadHistory").addEventListener("click", () => {
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;
  if (!confirm(i18n.getMessage("confirm_clear_download_history"))) return;
  chrome.storage.local.get(null, (data) => {
    chrome.storage.local.remove(Object.keys(data).filter(isRecordKey), () => {
      alert(i18n.getMessage("notify_download_history_cleared"));
    });
  });
});

// 작가 한 명의 기록 지우기. 입력은 작가 / 게시글 주소 또는 "service/user"
// (type="text"가 아닌 입력란이라 위의 저장 / 취소 버튼 처리 대상이 아님. 입력값은 저장하지 않음)
// 삭제는 백그라운드(event_page.js clear-creator-records)가 하고, 결과는 runtime 메시지로 돌려받음
const KNOWN_SITE_HOSTS = ["kemono.cr", "pawchive.st", "pawchive.pw"];

// 주소 또는 "service/user" → "service/user". 알 수 없는 형식이면 null
function parseCreatorInput(text) {
  const input = text.trim();
  let path = input;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^[^/\s]+\.[a-z]+\//i.test(input)) {
    try {
      const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : "https://" + input);
      const host = url.hostname.toLowerCase().replace(/^www\./, "");
      if (!KNOWN_SITE_HOSTS.includes(host)) return null;
      path = url.pathname;
    } catch (error) {
      return null;
    }
    const m = path.match(/^\/([^/]+)\/user\/([^/]+)(?:\/.*)?$/);
    return m ? `${m[1]}/${m[2]}` : null;
  }
  const m = path.match(/^\/?([^/\s]+)\/(?:user\/)?([^/\s]+)\/?$/);
  return m ? `${m[1]}/${m[2]}` : null;
}

let clearCreatorRequestId = null;

// 확인창을 띄우고 백그라운드에 삭제를 요청 (입력란의 삭제 버튼과 다운로드 기록 탭의 행 삭제 버튼이 함께 씀)
function requestClearCreator(key, count) {
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;
  if (!confirm(i18n.getMessage("confirm_clear_creator", [key, String(count)]))) return;
  clearCreatorRequestId = `${Date.now()}_${Math.random()}`;
  chrome.runtime.sendMessage({ type: "clear-creator-records", key: key, requestId: clearCreatorRequestId, source: "settings" });
}

document.getElementById("clearCreatorHistory").addEventListener("click", () => {
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;
  const key = parseCreatorInput(document.getElementById("txtClearCreator").value);
  if (!key) {
    alert(i18n.getMessage("notify_clear_creator_invalid"));
    return;
  }
  chrome.runtime.sendMessage({ type: "creator-status", keys: [key] }, (result) => {
    const stats = result && result[key];
    requestClearCreator(key, stats ? stats.complete + stats.partial + stats.failed : 0);
  });
});

chrome.runtime.onMessage.addListener((request) => {
  if (request.type !== "clear-creator-records-result" || request.requestId !== clearCreatorRequestId) return;
  clearCreatorRequestId = null;
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;
  alert(request.ok
    ? i18n.getMessage("notify_clear_creator_done", [request.key, String(request.posts), String(request.files)])
    : i18n.getMessage("notify_clear_creator_failed"));
  if (historyActive()) loadHistory();
});

// 받은 파일 / 게시글 기록 내보내기 (JSON 파일)
const HISTORY_FILE_FORMAT = "kemono-downloader-history";

document.getElementById("exportDownloadHistory").addEventListener("click", () => {
  chrome.storage.local.get(null, (data) => {
    const records = readRecords(data);
    const history = {
      format: HISTORY_FILE_FORMAT,
      version: 2, // 2: files에 새 형식 키("service/user/post/<id>")가 들어갈 수 있음. 가져오기는 1과 2 모두 읽음
      exported: new Date().toISOString(),
      files: records.files,
      posts: records.posts,
    };
    const blob = new Blob([JSON.stringify(history)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const date = new Date().toISOString().slice(0, 10);
    // 설정 페이지가 about:addons 안에 들어가 있어 <a download>가 막힐 수 있으므로 downloads API 사용
    chrome.downloads.download({ url: url, filename: `kemono-downloader-history-${date}.json`, saveAs: true }, () => {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    });
  });
});

// 받은 파일 / 게시글 기록 가져오기. 지금 기록에 합침 (같은 게시글은 더 나중 기록을 남김)
document.getElementById("importDownloadHistory").addEventListener("click", () => {
  document.getElementById("importDownloadHistoryFile").click();
});

document.getElementById("importDownloadHistoryFile").addEventListener("change", async (event) => {
  const i18n = (typeof browser !== 'undefined') ? browser.i18n : chrome.i18n;
  const file = event.target.files[0];
  event.target.value = ""; // 같은 파일을 다시 고를 수 있도록
  if (!file) return;

  let history;
  try {
    history = JSON.parse(await file.text());
    if (!history || history.format !== HISTORY_FILE_FORMAT) throw new Error("unknown format");
  } catch (error) {
    console.error("import history failed", error);
    alert(i18n.getMessage("notify_download_history_import_failed"));
    return;
  }

  // 새 형식 키는 그대로 (사용자 ID 등의 대소문자를 바꾸지 않음), 예전 형식(저장 경로)은 백그라운드와 같게 (경로 구분자 /, 소문자)
  const importedFiles = (Array.isArray(history.files) ? history.files : [])
    .filter((key) => typeof key === "string")
    .map((key) => isFileRecordKey(key) ? key : key.replace(/\\/g, "/").toLowerCase());
  const importedPosts = Object.entries(history.posts && typeof history.posts === "object" ? history.posts : {})
    .filter(([, record]) => record && typeof record.status === "string");

  // 같은 게시글은 지금 기록과 비교해야 하므로 해당 항목만 읽음
  // 파일 기록은 이미 있으면 덮어쓰지 않음 (예전 형식 기록의 작가 정보가 든 값을 1로 바꾸지 않도록)
  chrome.storage.local.get(importedPosts.map(([key]) => POST_RECORD_PREFIX + key).concat(importedFiles.map((key) => FILE_RECORD_PREFIX + key)), (current) => {
    const writes = {};
    for (const key of importedFiles) if (current[FILE_RECORD_PREFIX + key] === undefined) writes[FILE_RECORD_PREFIX + key] = 1;
    for (const [key, record] of importedPosts) {
      const existing = current[POST_RECORD_PREFIX + key];
      if (!existing || (record.time || 0) > (existing.time || 0)) writes[POST_RECORD_PREFIX + key] = record;
    }

    chrome.storage.local.set(writes, () => {
      alert(i18n.getMessage("notify_download_history_imported", [importedFiles.length.toString(), importedPosts.length.toString()]));
    });
  });
});

// === 기록 이전 (예전 형식 파일 기록 → 새 형식) ===
// 버튼을 누르면 백그라운드가 사이트 탭(없으면 새 탭)의 콘텐츠 스크립트로 이전을 진행함 (event_page.js의 "기록 이전" 참고)
// 진행 상태는 storage의 MIGRATION_STATUS_KEY(shared.js)로 받아 버튼 아래에 표시. 진행 중에 누르면 멈춤
let migrationStatus = null; // 마지막으로 읽은 상태
const MIGRATION_STATE_MESSAGES = {
  running: "options_migration_state_running",
  done: "options_migration_state_done",
  paused: "options_migration_state_paused",
  cancelled: "options_migration_state_cancelled",
  error: "options_migration_state_error",
};
const MIGRATION_ERROR_MESSAGES = {
  noPosts: "options_migration_error_no_posts",
  noTab: "options_migration_error_no_tab",
};

function renderMigrationStatus(status) {
  migrationStatus = status && typeof status === "object" ? status : null;
  const running = !!migrationStatus && migrationStatus.state === "running";
  document.getElementById("migrateRecords").textContent = chrome.i18n.getMessage(running ? "options_migrate_records_cancel" : "options_migrate_records");
  const line = document.getElementById("migrationStatusText");
  if (!migrationStatus || !MIGRATION_STATE_MESSAGES[migrationStatus.state]) {
    line.hidden = true;
    return;
  }
  const s = migrationStatus;
  const parts = [chrome.i18n.getMessage(MIGRATION_STATE_MESSAGES[s.state]) + (s.time ? ` (${new Date(s.time).toLocaleString()})` : "")];
  if (s.state === "error") {
    parts.push(MIGRATION_ERROR_MESSAGES[s.error] ? chrome.i18n.getMessage(MIGRATION_ERROR_MESSAGES[s.error]) : String(s.error || ""));
  } else {
    parts.push(chrome.i18n.getMessage("notify_migration_stats", [s.processed, s.total, s.matched, s.converted, s.removedLegacy, s.notFound, s.failedPosts].map((n) => String(n || 0))));
    if (s.error) parts.push(String(s.error));
  }
  line.textContent = parts.filter(Boolean).join(" — ");
  line.hidden = false;
}

// 예전 형식(저장 경로) 파일 기록 수. 한 덩어리 기록(downloadedFiles 배열)이 아직 남아 있으면 그것도 셈
function countLegacyFileRecords(data) {
  let count = Array.isArray(data.downloadedFiles) ? data.downloadedFiles.filter((key) => typeof key === "string" && !isFileRecordKey(key)).length : 0;
  for (const key of Object.keys(data)) {
    if (key.startsWith(FILE_RECORD_PREFIX) && !isFileRecordKey(key.substring(FILE_RECORD_PREFIX.length))) count++;
  }
  return count;
}

// 상태와, 예전 형식 기록이 남아 있으면 그 개수와 이전 안내를 표시
function refreshMigrationInfo() {
  chrome.storage.local.get(null, (data) => {
    renderMigrationStatus(data[MIGRATION_STATUS_KEY]);
    const count = countLegacyFileRecords(data);
    const hint = document.getElementById("migrationLegacyHint");
    hint.textContent = chrome.i18n.getMessage("options_migration_legacy_hint", [String(count)]);
    hint.hidden = count === 0;
  });
}

document.getElementById("migrateRecords").addEventListener("click", () => {
  if (migrationStatus && migrationStatus.state === "running") chrome.runtime.sendMessage({ type: "migration-cancel" });
  else chrome.runtime.sendMessage({ type: "migration-start" });
});

// 진행 상태는 바로, 예전 형식 기록 수는 기록이 바뀐 뒤 잠시 모아서 다시 셈 (이전 중에는 기록이 자주 바뀜)
let migrationInfoTimer = null;
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  if (changes[MIGRATION_STATUS_KEY]) renderMigrationStatus(changes[MIGRATION_STATUS_KEY].newValue);
  if (!Object.keys(changes).some((key) => key.startsWith(FILE_RECORD_PREFIX) || key === "downloadedFiles") || migrationInfoTimer) return;
  migrationInfoTimer = setTimeout(() => {
    migrationInfoTimer = null;
    refreshMigrationInfo();
  }, 1000);
});

// === 다운로드 기록 탭 ===
// 작가별 표. 탭을 열 때 storage 전체를 한 번 읽어 한 번에 묶음 (p: 기록 / 새 형식 f: 기록 수 / c: 작가 정보)
// 접힌 작가의 게시물은 DOM으로 만들지 않고, 펼칠 때 HISTORY_POST_PAGE개씩 만듦
// (c: 기록은 백그라운드만 씀. 여기서는 creator-meta 메시지로 보냄. 내보내기 / 가져오기는 c:를 다루지 않음)
const HISTORY_POST_PAGE = 200;
const HISTORY_CHECK_GAP = 300; // 새 글 확인 때 요청 사이의 간격 (ms)
const HISTORY_CHECK_CONCURRENCY = 2;
const HISTORY_DEFAULT_ORIGIN = SITE_ORIGINS[0]; // 사이트를 모르는 작가의 게시글 링크

// <history-pure>
// "service/user/post" → "service/user". 형식이 맞지 않으면 null
function historyCreatorKeyOf(postKey) {
  const slash = postKey.lastIndexOf("/");
  return slash > 0 && postKey.indexOf("/") < slash ? postKey.substring(0, slash) : null;
}

// storage 전체 → { creators: [작가], totals: { creators, posts, files, legacy }, globalExclude } (한 번 훑어 묶음)
// 작가 = { key, service, userId, name, site, excludeKeywords, newCheck, complete, partial, failed, lastTime, files, posts: [{ id, status, time, title, files }] }
//   files: 그 작가(게시물)의 새 형식 파일 기록 수. 작가는 p: 기록이 있는 경우만 만듦 (c: 기록만 있는 작가는 무시)
//   excludeKeywords: 작가별 제외 단어 (정하지 않았으면 null), newCheck: 마지막 다운로드 뒤에 시작한 새 글 확인 결과 { time, count, words } 또는 null
// globalExclude: 공용 제외 단어 (txtExcludeKeywords)
function groupHistoryRecords(data) {
  const creators = new Map();
  const fileCounts = new Map(); // 게시물 키 → 새 형식 파일 기록 수
  const metas = [];
  let fileTotal = 0;
  let legacy = Array.isArray(data.downloadedFiles) ? data.downloadedFiles.filter((key) => typeof key === "string" && !isFileRecordKey(key)).length : 0;
  let postTotal = 0;
  for (const key in data) {
    if (key.startsWith(FILE_RECORD_PREFIX)) {
      const fileKey = key.substring(FILE_RECORD_PREFIX.length);
      if (isFileRecordKey(fileKey)) {
        const postKey = fileKey.substring(0, fileKey.lastIndexOf("/"));
        fileCounts.set(postKey, (fileCounts.get(postKey) || 0) + 1);
        fileTotal++;
      } else {
        legacy++;
      }
    } else if (key.startsWith(POST_RECORD_PREFIX)) {
      const record = data[key];
      if (!record || (record.status !== "complete" && record.status !== "partial" && record.status !== "failed")) continue;
      const postKey = key.substring(POST_RECORD_PREFIX.length);
      const creatorKey = historyCreatorKeyOf(postKey);
      if (!creatorKey) continue;
      let creator = creators.get(creatorKey);
      if (!creator) {
        const slash = creatorKey.indexOf("/");
        creator = {
          key: creatorKey, service: creatorKey.substring(0, slash), userId: creatorKey.substring(slash + 1),
          name: "", site: "", excludeKeywords: null, newCheck: null, complete: 0, partial: 0, failed: 0, lastTime: 0, files: 0, posts: [],
        };
        creators.set(creatorKey, creator);
      }
      const time = Number(record.time) || 0;
      creator[record.status]++;
      if (time > creator.lastTime) creator.lastTime = time;
      creator.posts.push({ id: postKey.substring(creatorKey.length + 1), status: record.status, time: time, title: typeof record.title === "string" ? record.title : "", files: 0 });
      postTotal++;
    } else if (key.startsWith(CREATOR_META_PREFIX)) {
      metas.push(key);
    }
  }
  // 작가 정보는 lastTime을 다 센 뒤에 읽음 (마지막 다운로드보다 먼저 시작한 새 글 확인은 버림)
  for (const key of metas) {
    const creator = creators.get(key.substring(CREATOR_META_PREFIX.length));
    const meta = data[key];
    if (!creator || !meta || typeof meta !== "object") continue;
    if (typeof meta.name === "string") creator.name = meta.name;
    if (SITE_ORIGINS.includes(meta.site)) creator.site = meta.site;
    if (typeof meta.excludeKeywords === "string") creator.excludeKeywords = meta.excludeKeywords;
    const check = meta.newCheck;
    if (check && Number.isFinite(check.time) && Number.isInteger(check.count) && check.time >= creator.lastTime) {
      creator.newCheck = { time: check.time, count: check.count, words: typeof check.words === "string" ? check.words : "" };
    }
  }
  for (const [postKey, count] of fileCounts) {
    const creator = creators.get(historyCreatorKeyOf(postKey) || "");
    if (creator) creator.files += count;
  }
  for (const creator of creators.values()) {
    for (const post of creator.posts) post.files = fileCounts.get(creator.key + "/" + post.id) || 0;
  }
  return {
    creators: Array.from(creators.values()),
    totals: { creators: creators.size, posts: postTotal, files: fileTotal, legacy: legacy },
    globalExclude: typeof data.txtExcludeKeywords === "string" ? data.txtExcludeKeywords : "",
  };
}

// 작가의 새 글 수 (확인한 적이 없거나, 지금과 다른 제외 단어로 센 결과면 null)
function historyNewCount(creator, globalExclude) {
  const check = creator.newCheck;
  if (!check || check.words !== effectiveExcludeKeywords(creator.excludeKeywords, globalExclude)) return null;
  return check.count;
}

// 검색어가 ID / 플랫폼 / 작가명 / "플랫폼/ID" 중 하나에 들어 있는 작가만 (대소문자 구분 안 함)
function filterHistoryCreators(creators, query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return creators;
  return creators.filter((c) => c.userId.toLowerCase().includes(q) || c.service.toLowerCase().includes(q)
    || c.name.toLowerCase().includes(q) || c.key.toLowerCase().includes(q));
}

// 정렬 기준: id, service, name, status(실패 → 일부 실패 → 완료), new(새 글 수, 모르면 맨 뒤), last. dir: 1 오름차순, -1 내림차순
// 이름 / 새 글 수를 모르는 작가는 방향과 관계없이 뒤에 둠. 같으면 키 순서
const HISTORY_STATUS_ORDER = { complete: 0, partial: 1, failed: 2 };
function sortHistoryCreators(creators, sortKey, dir, globalExclude = "") {
  const text = (c) => (sortKey === "id" ? c.userId : sortKey === "service" ? c.service : c.name).toLowerCase();
  const num = (c) => (sortKey === "new" ? historyNewCount(c, globalExclude)
    : sortKey === "status" ? HISTORY_STATUS_ORDER[creatorOverallStatus(c)] || 0 : c.lastTime);
  const textual = sortKey === "id" || sortKey === "service" || sortKey === "name";
  return creators.slice().sort((a, b) => {
    let diff = 0;
    if (textual) {
      const ta = text(a);
      const tb = text(b);
      if (sortKey === "name" && (ta === "") !== (tb === "")) return ta === "" ? 1 : -1;
      diff = ta < tb ? -1 : ta > tb ? 1 : 0;
    } else {
      const na = num(a);
      const nb = num(b);
      if (sortKey === "new" && (na === null) !== (nb === null)) return na === null ? 1 : -1;
      diff = (na || 0) - (nb || 0);
    }
    return diff !== 0 ? diff * dir : (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  });
}
// </history-pure>

const historyState = {
  data: null, // groupHistoryRecords 결과
  sortKey: "last",
  sortDir: -1,
  query: "",
  expanded: new Set(), // 펼친 작가 키
  shown: new Map(), // 작가 키 → 지금 만든 게시물 수
  loaded: false,
};

function historyActive() {
  return !document.getElementById("tabHistory").hidden;
}

function loadHistory() {
  chrome.storage.local.get(null, (data) => {
    historyState.data = groupHistoryRecords(data);
    historyState.loaded = true;
    renderHistory();
  });
}

function historyText(key, subs) {
  return chrome.i18n.getMessage(key, subs);
}

function historyCell(text, className) {
  const td = document.createElement("td");
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function historyButton(className, text, title, key) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.dataset.key = key;
  button.textContent = text;
  if (title) button.title = title;
  return button;
}

const HISTORY_STATUS_MARK = { complete: "✓", partial: "⚠", failed: "✕" };
const HISTORY_COLUMNS = 9; // 작가 행의 칸 수 (펼친 게시물 표의 colSpan)

// 제외 단어 칸: 작가별 단어가 있으면 그 단어(빈 문자열은 "(없음)"), 없으면 공용 단어를 흐리게. 고치기 / 공용으로 되돌리기 버튼
function buildHistoryFilterCell(creator, globalExclude) {
  const td = document.createElement("td");
  td.className = "col-filter";
  const own = typeof creator.excludeKeywords === "string";
  const text = document.createElement("span");
  if (own) {
    text.textContent = creator.excludeKeywords || historyText("history_filter_none");
  } else {
    text.className = "history-sub";
    text.textContent = globalExclude || "-";
    text.title = historyText("history_filter_default");
  }
  td.appendChild(text);
  td.appendChild(historyButton("history-icon-btn history-filter-edit", "✎", historyText("history_filter_edit"), creator.key));
  if (own) td.appendChild(historyButton("history-icon-btn history-filter-reset", "↺", historyText("history_filter_reset"), creator.key));
  return td;
}

function renderHistory() {
  const state = historyState;
  if (!state.data) return;
  const t = state.data.totals;
  const globalExclude = state.data.globalExclude;
  document.getElementById("historySummary").textContent = historyText("history_summary", [t.creators, t.posts, t.files, t.legacy].map(String));
  for (const th of document.querySelectorAll("#historyTable th.sortable")) {
    th.classList.toggle("sorted-asc", th.dataset.sort === state.sortKey && state.sortDir === 1);
    th.classList.toggle("sorted-desc", th.dataset.sort === state.sortKey && state.sortDir === -1);
  }
  const list = sortHistoryCreators(filterHistoryCreators(state.data.creators, state.query), state.sortKey, state.sortDir, globalExclude);
  const empty = document.getElementById("historyEmpty");
  empty.hidden = list.length > 0;
  empty.textContent = historyText(state.data.creators.length === 0 ? "history_empty" : "history_no_match");
  document.getElementById("historyTable").hidden = list.length === 0;

  const body = document.getElementById("historyBody");
  const fragment = document.createDocumentFragment();
  for (const creator of list) {
    const open = state.expanded.has(creator.key);
    const tr = document.createElement("tr");
    tr.className = "history-row";
    const toggleCell = document.createElement("td");
    toggleCell.className = "col-toggle";
    toggleCell.appendChild(historyButton("history-toggle", open ? "▼" : "▶", historyText("history_toggle"), creator.key));
    tr.appendChild(toggleCell);
    tr.appendChild(historyCell(creator.userId));
    tr.appendChild(historyCell(creator.service));
    tr.appendChild(historyCell(creator.name || "-"));
    // 상태 아이콘 (개수와 마지막 다운로드 시각은 툴팁)
    const status = creatorOverallStatus(creator) || "complete";
    const statusCell = historyCell(HISTORY_STATUS_MARK[status], "col-status status-" + status);
    statusCell.title = historyText("status_creator_summary",
      [String(creator.complete), String(creator.partial), String(creator.failed), creator.lastTime ? new Date(creator.lastTime).toLocaleString() : "-"]);
    tr.appendChild(statusCell);
    // 새 글 (저장된 확인 결과. 모르면 "-")
    const newCount = historyNewCount(creator, globalExclude);
    const newCell = historyCell(newCount === null ? "-" : newCount > 0 ? `● ${formatNewPostCount(newCount)}` : "0", "num col-new" + (newCount > 0 ? " has-new" : ""));
    newCell.title = newCount === null ? historyText("history_new_unknown") : historyText("history_new_checked", [new Date(creator.newCheck.time).toLocaleString()]);
    tr.appendChild(newCell);
    tr.appendChild(buildHistoryFilterCell(creator, globalExclude));
    tr.appendChild(historyCell(creator.lastTime ? new Date(creator.lastTime).toLocaleString() : "-"));
    const deleteCell = document.createElement("td");
    deleteCell.className = "col-delete";
    deleteCell.appendChild(historyButton("btn danger history-delete", historyText("history_delete"), "", creator.key));
    tr.appendChild(deleteCell);
    fragment.appendChild(tr);
    if (open) fragment.appendChild(buildHistoryDetail(creator));
  }
  body.textContent = "";
  body.appendChild(fragment);
}

// 펼친 작가의 게시물 표 (최신순, 한 번에 HISTORY_POST_PAGE개)
function buildHistoryDetail(creator) {
  const tr = document.createElement("tr");
  tr.className = "history-detail";
  const td = document.createElement("td");
  td.colSpan = HISTORY_COLUMNS;
  if (!creator.sorted) creator.sorted = creator.posts.slice().sort((a, b) => b.time - a.time);
  const shown = Math.min(historyState.shown.get(creator.key) || HISTORY_POST_PAGE, creator.sorted.length);
  const table = document.createElement("table");
  table.className = "history-posts";
  const head = document.createElement("tr");
  for (const key of ["history_post_id", "history_post_title", "history_post_status", "history_post_date", "history_post_files"]) {
    const th = document.createElement("th");
    th.textContent = historyText(key);
    head.appendChild(th);
  }
  table.appendChild(head);
  const fragment = document.createDocumentFragment();
  for (let i = 0; i < shown; i++) {
    const post = creator.sorted[i];
    const row = document.createElement("tr");
    const idCell = document.createElement("td");
    const link = document.createElement("a");
    link.href = `${creator.site || HISTORY_DEFAULT_ORIGIN}/${encodeURIComponent(creator.service)}/user/${encodeURIComponent(creator.userId)}/post/${encodeURIComponent(post.id)}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = post.id;
    idCell.appendChild(link);
    row.appendChild(idCell);
    row.appendChild(historyCell(post.title || ""));
    row.appendChild(historyCell(`${HISTORY_STATUS_MARK[post.status]} ${historyText("history_status_" + post.status)}`, "status-" + post.status));
    row.appendChild(historyCell(post.time ? new Date(post.time).toLocaleString() : "-"));
    row.appendChild(historyCell(String(post.files), "num"));
    fragment.appendChild(row);
  }
  table.appendChild(fragment);
  td.appendChild(table);
  if (shown < creator.sorted.length) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "btn secondary history-more";
    more.dataset.key = creator.key;
    more.textContent = historyText("history_show_more", [String(creator.sorted.length - shown)]);
    td.appendChild(more);
  }
  tr.appendChild(td);
  return tr;
}

// 작가별 제외 단어 고치기 (prompt). 취소하면 그대로. 빈 칸으로 저장하면 "제외 없음"
function editCreatorKeywords(creator) {
  const current = effectiveExcludeKeywords(creator.excludeKeywords, historyState.data.globalExclude);
  const input = prompt(historyText("history_filter_prompt", [creator.name || creator.key]), current);
  if (input === null) return;
  setCreatorKeywords(creator, input.trim());
}

// value: 문자열 = 작가별 단어로 저장, null = 지움 (공용 단어를 씀). 백그라운드가 c:에 저장하면 storage 변경으로 다시 읽음
function setCreatorKeywords(creator, value) {
  chrome.runtime.sendMessage({ type: "creator-meta", key: creator.key, excludeKeywords: value });
  creator.excludeKeywords = value;
  renderHistory();
}

document.getElementById("historyBody").addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button || !button.dataset.key) return;
  const key = button.dataset.key;
  const creator = historyState.data && historyState.data.creators.find((c) => c.key === key);
  if (button.classList.contains("history-toggle")) {
    if (historyState.expanded.has(key)) historyState.expanded.delete(key);
    else historyState.expanded.add(key);
    renderHistory();
  } else if (button.classList.contains("history-more")) {
    historyState.shown.set(key, (historyState.shown.get(key) || HISTORY_POST_PAGE) + HISTORY_POST_PAGE);
    renderHistory();
  } else if (button.classList.contains("history-delete")) {
    if (creator) requestClearCreator(key, creator.complete + creator.partial + creator.failed);
  } else if (button.classList.contains("history-filter-edit")) {
    if (creator) editCreatorKeywords(creator);
  } else if (button.classList.contains("history-filter-reset")) {
    if (creator) setCreatorKeywords(creator, null);
  }
});

document.querySelector("#historyTable thead").addEventListener("click", (event) => {
  const th = event.target.closest("th.sortable");
  if (!th) return;
  if (historyState.sortKey === th.dataset.sort) historyState.sortDir = -historyState.sortDir;
  else {
    historyState.sortKey = th.dataset.sort;
    historyState.sortDir = th.dataset.sort === "id" || th.dataset.sort === "service" || th.dataset.sort === "name" ? 1 : -1;
  }
  renderHistory();
});

document.getElementById("historySearch").addEventListener("input", (event) => {
  historyState.query = event.target.value;
  renderHistory();
});

// 탭 전환. 기록 탭은 열 때마다 새로 읽음
function showTab(panelId) {
  for (const panel of document.querySelectorAll(".tab-panel")) panel.hidden = panel.id !== panelId;
  for (const button of document.querySelectorAll(".tab-btn")) {
    const active = button.dataset.tab === panelId;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  }
  document.body.classList.toggle("history-active", panelId === "tabHistory");
  if (panelId === "tabHistory") loadHistory();
}

for (const button of document.querySelectorAll(".tab-btn")) {
  button.addEventListener("click", () => showTab(button.dataset.tab));
}

// 기록이 바뀌면 (다운로드 중 등) 잠시 모아서 다시 읽음. 기록 탭이 열려 있을 때만
let historyReloadTimer = null;
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local" || !historyActive() || historyReloadTimer) return;
  if (!Object.keys(changes).some((key) => key.startsWith(POST_RECORD_PREFIX) || key.startsWith(FILE_RECORD_PREFIX)
    || key.startsWith(CREATOR_META_PREFIX) || key === "txtExcludeKeywords")) return;
  historyReloadTimer = setTimeout(() => {
    historyReloadTimer = null;
    if (historyActive()) loadHistory();
  }, 2000);
});

// === 새 글 확인: 모든 작가의 목록 첫 페이지(50개)를 사이트 API에서 받아 새 게시글 수를 세고 백그라운드(creator-meta)에 보냄 ===
// 셈은 작가 목록 배지와 같은 shared.js의 countNewPosts (기록 없음 + 마지막 다운로드 뒤에 게시 + 제외 단어에 걸리지 않음)
// 이름을 모르는 작가는 프로필에서 이름도 가져옴. 같은 버튼을 다시 누르면 멈춤. 요청은 동시에 2개까지, 시작 사이에 간격을 둠
let historyCheck = null; // 진행 중이면 { cancelled }

const historySleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function historyApiGet(origin, path) {
  let lastError = null;
  for (const accept of ["text/css", "*/*"]) {
    try {
      const response = await fetch(`${origin}/api/v1${path}`, { headers: { Accept: accept }, credentials: "include" });
      const body = await response.text();
      if (response.ok) return { status: response.status, body: body };
      lastError = { status: response.status, body: body };
      if (response.status === 404 || response.status === 400 || response.status === 429) return lastError;
    } catch (error) {
      lastError = { status: 0, body: "" };
    }
  }
  return lastError || { status: 0, body: "" };
}

function historyDecodeEntities(text) {
  return new DOMParser().parseFromString(String(text), "text/html").documentElement.textContent || "";
}

// 작가를 찾아볼 사이트 순서: 알고 있는 사이트 → SITE_ORIGINS 순서 (중복 없이)
function historyOriginOrder(site) {
  return Array.from(new Set((site ? [site] : []).concat(SITE_ORIGINS)));
}

// 한 사이트에서 작가 목록 첫 페이지 (/posts?o=0, 안 되면 /user/<id>?o=0). 비어 있거나 받지 못하면 null
async function fetchHistoryFirstPage(origin, base) {
  for (const path of [`${base}/posts?o=0`, `${base}?o=0`]) {
    const response = await historyApiGet(origin, path);
    if (response.status < 200 || response.status >= 300) continue;
    try {
      const json = JSON.parse(response.body);
      const list = Array.isArray(json) ? json : json && Array.isArray(json.posts) ? json.posts : null;
      if (list && list.length > 0) return list;
    } catch (error) {
      // JSON이 아님 → 다음 경로
    }
  }
  return null;
}

// 작가 한 명을 확인해 { name?, site?, newCheck } 를 돌려줌
// 사이트마다 차례로 시도해 목록이 있는 첫 사이트를 씀 (이름도 같은 사이트에서). 저장된 사이트와 다른 곳이 되면 site를 같이 돌려줌. 모두 안 되면 예외
async function checkHistoryCreator(creator, globalExclude) {
  const base = `/${encodeURIComponent(creator.service)}/user/${encodeURIComponent(creator.userId)}`;
  const time = Date.now();
  const words = effectiveExcludeKeywords(creator.excludeKeywords, globalExclude);
  let posts = null;
  let origin = "";
  for (const candidate of historyOriginOrder(creator.site)) {
    posts = await fetchHistoryFirstPage(candidate, base);
    if (posts) {
      origin = candidate;
      break;
    }
  }
  if (!posts) throw new Error("creator post list API not available");
  const recorded = new Set(creator.posts.map((post) => post.id));
  const result = { newCheck: { time: time, count: countNewPosts(posts, recorded, creator.lastTime, parseExcludeKeywords(words)), words: words } };
  if (origin !== creator.site) result.site = origin;
  if (!creator.name) {
    try {
      const json = JSON.parse((await historyApiGet(origin, `${base}/profile`)).body);
      if (json && typeof json.name === "string" && json.name) result.name = historyDecodeEntities(json.name);
    } catch (error) {
      // 이름은 다음에 다시 시도
    }
  }
  return result;
}

function setHistoryCheckStatus(text) {
  const line = document.getElementById("historyCheckStatus");
  line.textContent = text || "";
  line.hidden = !text;
}

async function runHistoryCheck() {
  const targets = historyState.data.creators.slice();
  if (targets.length === 0) return;
  const globalExclude = historyState.data.globalExclude;
  const run = { cancelled: false };
  historyCheck = run;
  const button = document.getElementById("historyCheckNew");
  button.textContent = historyText("history_check_cancel");
  let next = 0;
  let finished = 0;
  let withNew = 0;
  let failed = 0;
  setHistoryCheckStatus(historyText("history_check_progress", ["0", String(targets.length)]));
  const worker = async () => {
    while (!run.cancelled && next < targets.length) {
      const creator = targets[next++];
      try {
        const result = await checkHistoryCreator(creator, globalExclude);
        chrome.runtime.sendMessage({ type: "creator-meta", key: creator.key, name: result.name, site: result.site, newCheck: result.newCheck });
        // storage에 저장되기 전에도 바로 보이도록 지금 표에 반영
        creator.newCheck = result.newCheck;
        if (result.name) creator.name = result.name;
        if (result.site) creator.site = result.site;
        if (result.newCheck.count > 0) withNew++;
      } catch (error) {
        console.warn("new post check failed", creator.key, error);
        failed++;
      }
      finished++;
      setHistoryCheckStatus(historyText("history_check_progress", [String(finished), String(targets.length)]));
      renderHistory();
      await historySleep(HISTORY_CHECK_GAP);
    }
  };
  // 두 작업이 같은 시각에 시작하지 않도록 두 번째는 간격만큼 늦게 시작
  const workers = [];
  for (let i = 0; i < HISTORY_CHECK_CONCURRENCY; i++) workers.push(historySleep(i * HISTORY_CHECK_GAP).then(worker));
  await Promise.all(workers);
  historyCheck = null;
  button.textContent = historyText("history_check_new");
  setHistoryCheckStatus(historyText(run.cancelled ? "history_check_stopped" : "history_check_done",
    [String(finished - failed), String(targets.length), String(withNew), String(failed)]));
}

document.getElementById("historyCheckNew").addEventListener("click", () => {
  if (historyCheck) historyCheck.cancelled = true;
  else if (historyState.data) runHistoryCheck();
});

document.addEventListener("DOMContentLoaded", () => {
  localizeHtmlPage(); // UI 텍스트를 먼저 지역화합니다.
  load_settings();    // 그 다음 설정을 불러옵니다.
  initTooltips();
  refreshMigrationInfo();
  document.getElementById("historySearch").placeholder = chrome.i18n.getMessage("history_search_placeholder");
});
