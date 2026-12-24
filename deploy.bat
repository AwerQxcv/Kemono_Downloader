@echo off
chcp 65001 >nul
rem Windows용 배포 zip 생성 (deploy.sh와 같은 파일 구성)
rem Windows 10 이상에 기본 포함된 tar.exe를 사용하므로 7-Zip 설치가 필요 없음
setlocal enabledelayedexpansion
cd /d "%~dp0"

for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd_HHmmss"') do set STAMP=%%i
if not exist release mkdir release

rem 압축할 파일은 package-files.txt에서 읽음 (deploy.sh와 같은 목록. #으로 시작하는 줄과 빈 줄은 무시)
rem tar -T는 glob을 펼치지 않으므로 for로 popup.* / icon_*.png 같은 패턴을 파일 이름으로 바꿔서 넘김
set FILES=
for /f "usebackq eol=# delims=" %%l in ("package-files.txt") do (
  for %%f in (%%l) do set FILES=!FILES! %%f
)

tar -a -c -f "release\%STAMP%.zip" %FILES%
if errorlevel 1 (
  echo 압축에 실패했습니다.
  pause
  exit /b 1
)
echo release\%STAMP%.zip 생성 완료
pause
