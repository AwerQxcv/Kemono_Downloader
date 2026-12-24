// localizeHtmlPage는 shared.js에 있음 (popup.html에서 먼저 불러옴)
document.addEventListener('DOMContentLoaded', () => {
  localizeHtmlPage();
  const settingsBtn = document.getElementById('open-settings');
  // Устанавливаем title из messages.json
  settingsBtn.title = chrome.i18n.getMessage("button_open_settings");
});

// When page opened, data is loaded from storage in checkbox
// 다운로드 기록(f:/p:)이 많아도 팝업이 느려지지 않도록 체크박스 키만 읽음
const checkboxIds = Array.from(document.querySelectorAll('input[type="checkbox"]'), (cb) => cb.id);
chrome.storage.local.get(checkboxIds, (data) => {
  document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
    if (data[cb.id] !== undefined) {
      cb.checked = data[cb.id];
    }
  });
});

// Autosave for checkboxes
document.querySelectorAll('input[type="checkbox"]').forEach(cb => {
  cb.addEventListener('change', () => {
    chrome.storage.local.set({ [cb.id]: cb.checked });
  });
});

// Sync when storage changes.
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local') {
    for (let [key, { newValue }] of Object.entries(changes)) {
      const el = document.getElementById(key);
      if (el && el.type === 'checkbox') {
        el.checked = newValue;
      }
    }
  }
});

// Open Settings button handler
document.getElementById('open-settings').addEventListener('click', () => {
  if (chrome.runtime.openOptionsPage) {
    chrome.runtime.openOptionsPage();
  } else {
    window.open(chrome.runtime.getURL('settings.html'));
  }
});
