; Single-file launcher: unpacks the app once into %LOCALAPPDATA%\CapyU\app-<version> and starts it.
; Later launches find the folder (marker file .ok) and start in milliseconds — no per-launch extraction.
Unicode true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
Name "CapyU"
Icon "..\assets\icon.ico"
OutFile "${OUTFILE}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "CapyU"
VIAddVersionKey "FileDescription" "CapyU - AI & dev-service usage monitor"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "MIT License"

Section
  StrCpy $0 "$LOCALAPPDATA\CapyU\app-${VERSION}"
  IfFileExists "$0\.ok" launch
  RMDir /r "$0"
  SetOutPath "$0"
  File /r "app\*.*"
  FileOpen $1 "$0\.ok" w
  FileClose $1
launch:
  Exec '"$0\CapyU.exe"'
SectionEnd
