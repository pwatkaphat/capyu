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
  ; two launches at once: the second waits here until the first has finished unpacking (released when that stub exits)
  System::Call 'kernel32::CreateMutexW(p 0, i 0, w "Local\CapyU.Native.Setup") p .r9'
  System::Call 'kernel32::WaitForSingleObject(p r9, i 90000)'
  IfFileExists "$0\.ok" launch
  RMDir /r "$0"
  SetOutPath "$0"
  File /r "app\*.*"
  FileOpen $1 "$0\.ok" w
  FileClose $1
launch:
  Exec '"$0\CapyU.exe"'
  ; tidy up older versions. A folder that is in use (old version still running) cannot be renamed, so it is left alone.
  FindFirst $2 $3 "$LOCALAPPDATA\CapyU\app-*"
next:
  StrCmp $3 "" done
  StrCmp $3 "app-${VERSION}" skip
  StrCpy $4 $3 4 -4
  StrCmp $4 ".del" 0 +3
    RMDir /r "$LOCALAPPDATA\CapyU\$3"
    Goto skip
  ClearErrors
  Rename "$LOCALAPPDATA\CapyU\$3" "$LOCALAPPDATA\CapyU\$3.del"
  IfErrors skip
  RMDir /r "$LOCALAPPDATA\CapyU\$3.del"
skip:
  FindNext $2 $3
  Goto next
done:
  FindClose $2
SectionEnd
