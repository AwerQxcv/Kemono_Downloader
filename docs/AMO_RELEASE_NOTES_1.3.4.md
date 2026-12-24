# AMO release notes 1.3.4

Paste each section's text (without the heading) into the Release notes field of the matching language on addons.mozilla.org.

## en

- Creator downloads: choose which pages to download (current page, or e.g. 1,3-5; empty = all).
- New "Download history" tab in settings: per-creator table with status, new-post indicator, filter words, post list, search/sort, and a "Check for new posts" button.
- Creator list pages on the site now show badges for creators you downloaded: ✓ complete, ⚠ partial, ✕ failures, and a blue ● for new posts.
- Per-creator exclude keywords, prefilled in the creator download prompt.
- New right-click menus: "Re-download this post" on posts, and "Delete this creator's download history" (also available in settings).
- New option to skip files whose original cannot be downloaded (off by default).
- Skip records now use a compact post/file ID format, so they survive path changes and use far less storage.
- Faster and lighter: background-pushed progress, next-post prefetch, parallel requests, and single posts can be downloaded during a creator download.
- Fixed leaked temporary URLs, batches that never finished when a tab closed, and several stuck-progress cases.
- The "Browser download history" skip mode was removed and is switched to "Use the extension's own record" automatically. Use the new "Migrate records to the new format" button in settings to convert old records (it re-reads each post, can take a while, and is resumable).

## ja

- 作者一括ダウンロードで取得するページを選択可能に(現在のページ、または 1,3-5 など。空欄は全ページ)。
- 設定に「ダウンロード履歴」タブを追加:作者別の表(状態、新着表示、除外キーワード、投稿一覧、検索・並べ替え)と「新着を確認」ボタン。
- サイトの作者一覧にバッジを表示:✓完了、⚠一部のみ、✕失敗あり、新着投稿は青い●。
- 作者ごとの除外キーワード(ダウンロード時の入力欄に自動入力)。
- 右クリックメニューを追加:投稿の「この投稿をもう一度保存」、「この作者のダウンロード履歴を削除」(設定ページからも可能)。
- 原本を取得できないファイルをスキップする新オプション(初期値はオフ)。
- スキップ記録を投稿・ファイルIDの軽量な形式に変更。パス設定を変えても有効で、容量も大幅に削減。
- 高速化・軽量化:進捗のプッシュ通知、次の投稿の先読み、並列リクエスト、作者一括ダウンロード中の単一投稿ダウンロード。
- 一時URLのリーク、タブを閉じるとバッチが終わらない問題、進捗が止まる複数のケースを修正。
- 「ブラウザのダウンロード履歴」スキップ方式を廃止し、「拡張機能の記録を使用」へ自動切り替え。設定の新しい「記録を新形式に移行」ボタンで旧記録を変換できます(各投稿を読み直すため時間がかかり、中断・再開可能)。

## ko

- 작가 일괄 다운로드에서 받을 페이지 선택 가능(현재 페이지, 또는 1,3-5 같은 범위, 비우면 전체).
- 설정에 "다운로드 기록" 탭 추가: 작가별 표(상태, 새 글 표시, 제외 키워드, 게시글 목록, 검색·정렬)와 "새 글 확인" 버튼.
- 사이트 작가 목록에 배지 표시: ✓ 완료, ⚠ 일부 완료, ✕ 실패 있음, 새 글은 파란 ●.
- 작가별 제외 키워드(작가 다운로드 안내창에 자동으로 채워집니다).
- 우클릭 메뉴 추가: 게시글 "이 게시글 다시 받기", "이 작가의 다운로드 기록 삭제"(설정 페이지에서도 가능).
- 원본을 받을 수 없는 파일을 건너뛰는 새 옵션(기본은 꺼짐).
- 건너뛰기 기록을 게시글·파일 ID 기반의 가벼운 형식으로 변경: 경로 설정을 바꿔도 유지되고 저장 용량이 크게 줄었습니다.
- 더 빠르고 가볍게: 진행 상황 푸시, 다음 게시글 미리 불러오기, 병렬 요청, 작가 다운로드 중 단일 게시글 다운로드.
- 임시 주소 누수, 탭을 닫으면 끝나지 않던 배치, 진행이 멈추던 여러 경우를 수정.
- "브라우저 다운로드 기록" 건너뛰기 방식을 제거하고 "확장 프로그램의 기록 사용"으로 자동 전환합니다. 설정의 새 "기록 이전 (새 형식으로)" 버튼으로 예전 기록을 변환할 수 있습니다(게시글을 다시 읽어 시간이 걸릴 수 있고, 중단 후 이어서 가능).

## ru

- Загрузка автора: можно выбрать страницы (текущая, либо например 1,3-5; пусто = все).
- Новая вкладка «История загрузок» в настройках: таблица по авторам со статусом, индикатором новых постов, словами-фильтрами, списком постов, поиском и сортировкой, а также кнопка «Проверить новые посты».
- В списках авторов на сайте появились значки: ✓ всё загружено, ⚠ частично, ✕ есть ошибки, синий ● — новые посты.
- Слова-исключения для каждого автора (подставляются в окно загрузки автора).
- Новые пункты контекстного меню: «Скачать этот пост заново» для постов и «Удалить историю загрузок этого автора» (также доступно в настройках).
- Новый параметр: пропускать файлы, оригинал которых недоступен (по умолчанию выключен).
- Записи пропуска теперь хранятся по ID поста и файла: они не зависят от настроек пути и занимают гораздо меньше места.
- Быстрее и легче: прогресс передаётся из фона, подгрузка следующего поста, параллельные запросы, отдельный пост можно скачать во время загрузки автора.
- Исправлены утечки временных ссылок, незавершавшиеся пакеты при закрытии вкладки и несколько случаев зависшего прогресса.
- Режим пропуска «История загрузок браузера» удалён и автоматически заменён на «Использовать записи расширения». Старые записи можно преобразовать новой кнопкой «Перенос записей в новый формат» в настройках (посты читаются заново, это может занять время; можно отменить и продолжить).
