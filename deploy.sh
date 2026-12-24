date=$(date '+%Y%m%d_%T' | tr -d :)
cd "$(dirname "$0")" || exit 1
mkdir -p release
# 압축할 파일은 package-files.txt에서 읽음 (deploy.bat과 같은 목록).
# 주석/빈 줄은 빼고, Windows에서 CRLF로 체크아웃된 경우를 위해 \r도 지움.
# $files를 따옴표 없이 넘겨 popup.* / icon_*.png 같은 glob을 bash가 펼치게 함
files=$(sed -e 's/\r$//' -e '/^#/d' -e '/^[[:space:]]*$/d' package-files.txt)
7zz a "./release/$date.zip" $files
