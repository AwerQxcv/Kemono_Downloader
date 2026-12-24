// localizeHtmlPage는 shared.js에 있음 (update-notes.html에서 먼저 불러옴)
if (typeof browser !== 'undefined' && browser.runtime) {
    const manifest = browser.runtime.getManifest();
    document.getElementById('cur-version').textContent = 'v' + manifest.version;
}

const params = new URLSearchParams(location.search);
const prev = params.get('prev') ?? '-';

document.getElementById('prev-version').textContent = 'v' + prev;
document.addEventListener('DOMContentLoaded', () => { localizeHtmlPage(); });
document.getElementById('closeBtn').addEventListener('click', () => {
    window.close();
});