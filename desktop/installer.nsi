; Finlora-Setup.exe: one click, for this Windows user only (no administrator), then Finlora opens.
; Built by build.ps1. Installed apps run it themselves with /S (silent) for a newer version.
;
; It unpacks next to the installed Finlora first and only then changes places with it, so an update that
; is cut off leaves the old one working. The folders are always the same ones: nothing else is ever removed.
; A Finote that is installed as well is another program: this one doesn't touch it.
Unicode true
ManifestDPIAware true
ManifestSupportedOS Win10
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include LogicLib.nsh
!include WinVer.nsh
!include x64.nsh

!define HOME "$LOCALAPPDATA\Programs\Finlora"
!define ENTRY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Finlora"   ; Windows Settings -> Apps

Name "Finlora"
Caption "Finlora"
UninstallCaption "Finlora"
OutFile "Finlora-Setup.exe"
Icon "icon.ico"
UninstallIcon "icon.ico"
ChangeUI all "${NSISDIR}\Contrib\UIs\sdbarker_tiny.exe"
XPStyle on
SetFont "Segoe UI" 9
AutoCloseWindow true
ShowInstDetails nevershow
ShowUninstDetails nevershow
PageEx instfiles
    PageCallbacks "" start
    Caption " "
PageExEnd
PageEx un.instfiles
    PageCallbacks "" un.start
    Caption " "
PageExEnd

LoadLanguageFile "${NSISDIR}\Contrib\Language files\English.nlf"   ; the first one is also for every other language
LoadLanguageFile "${NSISDIR}\Contrib\Language files\Indonesian.nlf"
LangString WORKING ${LANG_ENGLISH} "Installing Finlora..."
LangString WORKING ${LANG_INDONESIAN} "Memasang Finlora..."
LangString OLD ${LANG_ENGLISH} "Finlora needs Windows 10 or newer (64-bit)."
LangString OLD ${LANG_INDONESIAN} "Finlora butuh Windows 10 atau yang lebih baru (64-bit)."
LangString OPENED ${LANG_ENGLISH} "Finlora is still open. Close it, then try again."
LangString OPENED ${LANG_INDONESIAN} "Finlora masih terbuka. Tutup dulu, lalu coba lagi."
LangString REMOVE ${LANG_ENGLISH} "Remove Finlora from this computer? Your notes stay in your Finlora account."
LangString REMOVE ${LANG_INDONESIAN} "Hapus Finlora dari komputer ini? Catatanmu tetap ada di akun Finlora-mu."
LangString REMOVING ${LANG_ENGLISH} "Removing Finlora..."
LangString REMOVING ${LANG_INDONESIAN} "Menghapus Finlora..."

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductName" "Finlora"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileDescription" "Finlora Setup"
VIAddVersionKey /LANG=${LANG_ENGLISH} "CompanyName" "Finlora"
VIAddVersionKey /LANG=${LANG_ENGLISH} "LegalCopyright" "Finlora"
VIAddVersionKey /LANG=${LANG_ENGLISH} "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=${LANG_ENGLISH} "ProductVersion" "${VERSION}"

; What the window shows: Finlora's icon, one line of text and a bar in Finlora's green. Nothing to press.
!macro LOOK TEXT
    FindWindow $0 "#32770" "" $HWNDPARENT
    SetCtlColors $HWNDPARENT "" FCFEFC
    SetCtlColors $0 "" FCFEFC
    ${ForEach} $1 -1 3 + 1   ; the line at the bottom (-1) and the buttons
        GetDlgItem $2 $HWNDPARENT $1
        ShowWindow $2 0
    ${Next}
    GetDlgItem $2 $HWNDPARENT 1028   ; the name of the program that made this
    ShowWindow $2 0
    GetDlgItem $2 $0 1006
    SetCtlColors $2 17201B FCFEFC
    GetDlgItem $2 $0 1031              ; the icon
    SetCtlColors $2 "" FCFEFC
    GetDlgItem $2 $0 1004
    System::Call 'uxtheme::SetWindowTheme(p r2, w " ", w " ")'
    SendMessage $2 0x409 0 0x6B9A1E    ; the bar (blue, green, red)
    SendMessage $2 0x2001 0 0xE3EBDC   ; behind it
    System::Call '*(i, i, i, i) p .r3' ; the window ends as far below the bar as everything begins from its left
    System::Call 'user32::GetWindowRect(p r2, p r3)'
    System::Call '*$3(i, i, i, i .r5)'
    System::Call 'user32::GetWindowRect(p r0, p r3)'
    System::Call '*$3(i .r4, i, i, i)'
    System::Call 'user32::GetWindowRect(p $HWNDPARENT, p r3)'
    System::Call '*$3(i .r6, i .r7, i .r8, i)'
    System::Free $3
    IntOp $8 $8 - $6
    IntOp $5 $5 - $7
    IntOp $5 $5 + $4
    IntOp $5 $5 - $6
    System::Call 'user32::SetWindowPos(p $HWNDPARENT, p 0, i 0, i 0, i r8, i r5, i 0x16)'
    SetDetailsPrint textonly
    DetailPrint "${TEXT}"
    SetDetailsPrint none
!macroend

; Only one at a time (also not an installer and the uninstaller together).
!macro ONE_AT_A_TIME
    System::Call 'kernel32::CreateMutex(p 0, i 0, t "Finlora-Setup") ?e'
    Pop $0
    ${If} $0 <> 0
        Quit
    ${EndIf}
!macroend

; Renames a folder, for a while if need be: Finlora may still be closing, or a virus scanner looking at new files.
!macro MOVE FROM TO
    ${For} $0 1 60
        ClearErrors
        Rename "${FROM}" "${TO}"
        ${IfNot} ${Errors}
            ${Break}
        ${EndIf}
        Sleep 500
    ${Next}
!macroend

; Puts the installed Finlora aside, as "<its folder>.old". Not possible while it is open: then it is asked to close
; (or, in an update, waited for). $1 = "open" when that didn't work.
!macro PUT_ASIDE
    StrCpy $1 ""
    ${If} ${FileExists} "${HOME}\*.*"
        RMDir /r "${HOME}.old"
        ${IfNot} ${Silent}
            ExecWait '"${HOME}\Finlora.exe" --quit'
        ${EndIf}
        !insertmacro MOVE "${HOME}" "${HOME}.old"
        ${If} ${FileExists} "${HOME}\*.*"
            StrCpy $1 "open"
        ${EndIf}
    ${EndIf}
!macroend

Function .onInit
    !insertmacro ONE_AT_A_TIME
    ${IfNot} ${AtLeastWin10}
    ${OrIfNot} ${RunningX64}
        MessageBox MB_OK|MB_ICONSTOP "$(OLD)" /SD IDOK
        Quit
    ${EndIf}
FunctionEnd

Function start
    !insertmacro LOOK "$(WORKING)"
FunctionEnd

Section
    RMDir /r "${HOME}.new"
    ClearErrors
    SetOutPath "${HOME}.new"
    File /r /x electron.exe /x default_app.asar /x locales /x dxcompiler.dll "${ELECTRON}\*"   ; dxcompiler.dll: only for WebGPU
    File "build\Finlora.exe"
    SetOutPath "${HOME}.new\locales"
    File "${ELECTRON}\locales\en-US.pak"
    File "${ELECTRON}\locales\id.pak"
    SetOutPath "${HOME}.new\resources\app"
    File main.js
    File page.html
    File package.json
    File key.pub
    WriteUninstaller "${HOME}.new\Uninstall.exe"
    SetOutPath "$TEMP"   ; (a folder that is in use can't be renamed)
    ${If} ${Errors}   ; not every file could be written (a full disk): the installed one stays
        RMDir /r "${HOME}.new"
        Quit
    ${EndIf}

    try:
    !insertmacro PUT_ASIDE
    ${If} $1 == "open"
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(OPENED)" /SD IDCANCEL IDRETRY try
        RMDir /r "${HOME}.new"
        Quit
    ${EndIf}
    !insertmacro MOVE "${HOME}.new" "${HOME}"
    ${IfNot} ${FileExists} "${HOME}\*.*"   ; the new one can't come: back to the one that was there
        Rename "${HOME}.old" "${HOME}"
        Quit
    ${EndIf}

    WriteRegStr HKCU "${ENTRY}" "DisplayName" "Finlora"
    WriteRegStr HKCU "${ENTRY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${ENTRY}" "DisplayIcon" "${HOME}\Finlora.exe"
    WriteRegStr HKCU "${ENTRY}" "Publisher" "Finlora"
    WriteRegStr HKCU "${ENTRY}" "InstallLocation" "${HOME}"
    WriteRegStr HKCU "${ENTRY}" "UninstallString" '"${HOME}\Uninstall.exe"'
    WriteRegStr HKCU "${ENTRY}" "QuietUninstallString" '"${HOME}\Uninstall.exe" /S'
    SectionGetSize 0 $0
    WriteRegDWORD HKCU "${ENTRY}" "EstimatedSize" $0
    WriteRegDWORD HKCU "${ENTRY}" "NoModify" 1
    WriteRegDWORD HKCU "${ENTRY}" "NoRepair" 1

    ${IfNot} ${Silent}   ; an update leaves the shortcuts as they are, also one that was removed
        ExecWait '"${HOME}\Finlora.exe" --shortcuts'
        Exec '"${HOME}\Finlora.exe"'
    ${EndIf}
    RMDir /r "${HOME}.old"
SectionEnd

Function un.onInit
    !insertmacro ONE_AT_A_TIME
    MessageBox MB_YESNO|MB_ICONQUESTION "$(REMOVE)" /SD IDYES IDYES +2
    Quit
FunctionEnd

Function un.start
    !insertmacro LOOK "$(REMOVING)"
FunctionEnd

Section Uninstall
    SetAutoClose true
    SetOutPath "$TEMP"
    try:
    !insertmacro PUT_ASIDE
    ${If} $1 == "open"
        MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(OPENED)" /SD IDCANCEL IDRETRY try
        Quit
    ${EndIf}
    RMDir /r "${HOME}.old"
    RMDir /r "$APPDATA\Finlora"   ; the sign-in and the window's size; the notes are on the server
    Delete "$SMPROGRAMS\Finlora.lnk"
    Delete "$DESKTOP\Finlora.lnk"
    DeleteRegKey HKCU "${ENTRY}"
SectionEnd
