!include MUI2.nsh
!include x64.nsh
Name "DSH Switch"
RequestExecutionLevel user
BrandingText "DSH Switch"
AutoCloseWindow true
!define MUI_LANGDLL_ALWAYSSHOW
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
UninstPage custom un.Confirm un.Accept
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro addLangs
!include "$%DSH_PACKAGE_SESSION%\strings.nsh"

Function .onInit
  !insertmacro profile
  ${IfNot} ${IsNativeAMD64}
    SetErrorLevel 30
    Quit
  ${EndIf}
  StrCpy $LANGUAGE 1033
  ${IfNot} ${Silent}
    !insertmacro MUI_LANGDLL_DISPLAY
  ${EndIf}
FunctionEnd

Section Install
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "$%DSH_PACKAGE_SESSION%\Gate.exe"
  ExecWait '"$PLUGINSDIR\Gate.exe" install-tree "$INSTDIR"' $0
  IfErrors installFailed
  StrCmp $0 0 0 installFailed
  SetCompress off
  ClearErrors
  File "/oname=$PLUGINSDIR\app.zip" "${APP_64}"
  IfErrors installFailed
  ExecWait '"$PLUGINSDIR\Gate.exe" preflight-install "$INSTDIR" "$PLUGINSDIR\app.zip"' $0
  IfErrors installFailed
  StrCmp $0 0 0 installFailed
  StrCpy $R9 0
  IfFileExists "$INSTDIR\${Uninstaller}" upgrade
  IfFileExists "$INSTDIR\*.*" installFailed
  Goto extract
  upgrade:
    StrCpy $R9 1
    SetOutPath "$PLUGINSDIR"
    CopyFiles /SILENT "$INSTDIR\${Uninstaller}" "$PLUGINSDIR\previous.exe"
    ExecWait '"$PLUGINSDIR\previous.exe" /S --updated _?=$INSTDIR' $0
    IfErrors installFailed
    StrCmp $0 0 0 installFailed
  extract:
    SetOutPath "$INSTDIR"
    nsisunz::Unzip "$PLUGINSDIR\app.zip" "$INSTDIR"
    Pop $0
    StrCmp $0 "success" 0 extractFailed
    ClearErrors
    WriteUninstaller "$INSTDIR\${Uninstaller}"
    File "/oname=Uninstall DSH Switch.ps1" "${PROJECT_DIR}\installer\Uninstall.ps1"
    CreateDirectory "$desktopDir"
    CreateDirectory "$programsDir"
    CreateShortcut "$desktopDir\DSH Switch.lnk" "$INSTDIR\DSH Switch.exe" "" "$INSTDIR\DSH Switch.exe" 0
    CreateShortcut "$programsDir\DSH Switch.lnk" "$INSTDIR\DSH Switch.exe" "" "$INSTDIR\DSH Switch.exe" 0
    WriteRegStr HKCU "${UninstallKey}" DisplayName "DSH Switch"
    WriteRegStr HKCU "${UninstallKey}" DisplayVersion "${VERSION}"
    WriteRegStr HKCU "${UninstallKey}" InstallLocation "$INSTDIR"
    WriteRegStr HKCU "${UninstallKey}" DisplayIcon "$INSTDIR\DSH Switch.exe"
    StrCpy $1 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "$INSTDIR\Uninstall DSH Switch.ps1"'
    WriteRegStr HKCU "${UninstallKey}" UninstallString '$1'
    WriteRegStr HKCU "${UninstallKey}" QuietUninstallString '$1 /S'
    WriteRegDWORD HKCU "${UninstallKey}" Language $LANGUAGE
    IfErrors extractFailed
    Goto installed
  extractFailed:
    StrCmp $R9 1 installFailed
    SetOutPath "$TEMP"
    !include "$%DSH_PACKAGE_SESSION%\remove.nsh"
    Delete "$INSTDIR\${Uninstaller}"
    Delete "$INSTDIR\Uninstall DSH Switch.ps1"
    RMDir "$INSTDIR\resources"
    RMDir "$INSTDIR"
  removalFailed:
  installFailed:
    MessageBox MB_ICONSTOP|MB_OK "$(dsh_setupFailed)" /SD IDOK
    SetErrorLevel 31
    Abort
  installed:
SectionEnd

Function un.onInit
  !insertmacro profile
  ReadRegDWORD $LANGUAGE HKCU "${UninstallKey}" Language
  StrCpy $langTag "en"
  ${Switch} $LANGUAGE
    ${Case} 2052
      StrCpy $langTag "zh-CN"
      ${Break}
    ${Case} 1036
      StrCpy $langTag "fr"
      ${Break}
    ${Case} 1049
      StrCpy $langTag "ru"
      ${Break}
    ${Case} 3082
      StrCpy $langTag "es"
      ${Break}
    ${Default}
      StrCpy $LANGUAGE 1033
  ${EndSwitch}
  !insertmacro customUnInit
FunctionEnd

Function un.Confirm
  ${If} ${isUpdated}
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "$(dsh_review)" "DSH Switch"
  nsDialogs::Create 1018
  Pop $0
  StrCmp $0 error 0 +3
    SetErrorLevel 24
    Quit
  StrCpy $1 "$(dsh_unrecoverable)"
  StrCmp $status "CLEAN_OFFICIAL" 0 +2
    StrCpy $1 "$(dsh_clean)"
  StrCmp $status "NEEDS_RESTORE" 0 +2
    StrCpy $1 "$(dsh_restore)"
  ${NSD_CreateLabel} 0 3u 100% 32u "$1"
  Pop $0
  ${NSD_CreateCheckBox} 0 40u 100% 22u "$(dsh_cache)"
  Pop $cacheBox
  ${If} $status != "CLEAN_OFFICIAL"
  ${AndIf} $status != "NEEDS_RESTORE"
    EnableWindow $cacheBox 0
    ${NSD_CreateCheckBox} 0 68u 100% 32u "$(dsh_escape)"
    Pop $consentBox
    GetDlgItem $1 $HWNDPARENT 1
    EnableWindow $1 0
    ${NSD_OnClick} $consentBox un.Toggle
  ${EndIf}
  nsDialogs::Show
FunctionEnd

Function un.Toggle
  Pop $0
  ${NSD_GetState} $consentBox $consent
  GetDlgItem $1 $HWNDPARENT 1
  EnableWindow $1 $consent
FunctionEnd

Function un.Accept
  ${NSD_GetState} $cacheBox $cache
  ${If} $status != "CLEAN_OFFICIAL"
  ${AndIf} $status != "NEEDS_RESTORE"
  ${AndIf} $consent != 1
    Abort
  ${EndIf}
FunctionEnd

Function un.Release
  ${If} $lockHandle > 0
    System::Call 'kernel32::CloseHandle(p $lockHandle)'
    StrCpy $lockHandle 0
  ${EndIf}
FunctionEnd
Function un.onUninstSuccess
  Call un.Release
FunctionEnd
Function un.onUninstFailed
  Call un.Release
FunctionEnd

Section Uninstall
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "$%DSH_PACKAGE_SESSION%\Gate.exe"
  ExecWait '"$PLUGINSDIR\Gate.exe" install-tree "$INSTDIR"' $0
  IfErrors removalFailed
  StrCmp $0 0 0 removalFailed
  ${IfNot} ${isUpdated}
    !insertmacro customUnInstall
  ${EndIf}
  SetOutPath "$TEMP"
  !include "$%DSH_PACKAGE_SESSION%\remove.nsh"
  ClearErrors
  Delete "$INSTDIR\${Uninstaller}"
  IfErrors removalFailed
  Delete "$INSTDIR\Uninstall DSH Switch.ps1"
  IfErrors removalFailed
  RMDir "$INSTDIR\resources"
  RMDir "$INSTDIR"
  ${IfNot} ${isUpdated}
    Delete "$desktopDir\DSH Switch.lnk"
    Delete "$programsDir\DSH Switch.lnk"
    DeleteRegKey HKCU "${UninstallKey}"
  ${EndIf}
  Goto removed
  removalFailed:
    MessageBox MB_ICONSTOP|MB_OK "$(dsh_failed)" /SD IDOK
    SetErrorLevel 25
    Abort
  removed:
SectionEnd
