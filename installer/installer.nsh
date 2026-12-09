!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh
!include WordFunc.nsh

!define UninstallKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
!define Uninstaller "resources\uninstall.nsis"
Var desktopDir
Var programsDir
Var initial
Var status
Var consent
Var cache
Var consentBox
Var cacheBox
Var lockHandle
Var langTag

!macro setEnv name value
  System::Call 'kernel32::SetEnvironmentVariableW(w "${name}", w "${value}") i'
!macroend

; A private profile maps this process's HKCU to an application hive. Both
; profiles use the same install, shortcut, registry and uninstall sections.
!macro profile
  SetShellVarContext current
  SetRegView 64
  ReadEnvStr $0 DSH_SWITCH_TEST_ROOT
  ${If} $0 != ""
    ReadEnvStr $1 USERPROFILE
    ReadEnvStr $2 LOCALAPPDATA
    ReadEnvStr $3 TEMP
    StrCmp $1 "$0\userprofile" 0 badProfile
    StrCmp $2 "$0\localappdata" 0 badProfile
    StrCmp $3 "$0\temp" 0 badProfile
    IfFileExists "$0\private-profile.marker" 0 badProfile
    System::Call 'advapi32::RegLoadAppKeyW(w "$0\profile.hiv", *p .r4, i 0xf003f, i 0, i 0) i.r5'
    StrCmp $5 0 0 badProfile
    System::Call 'advapi32::RegOverridePredefKey(p 0x80000001, p r4) i.r5'
    StrCmp $5 0 0 badProfile
    StrCpy $desktopDir "$1\Desktop"
    StrCpy $programsDir "$1\Start Menu\Programs"
    Goto profileReady
    badProfile:
      SetErrorLevel 30
      Quit
  ${Else}
    StrCpy $desktopDir "$DESKTOP"
    StrCpy $programsDir "$SMPROGRAMS"
    StrCpy $2 "$LOCALAPPDATA"
  ${EndIf}
  profileReady:
  StrCpy $INSTDIR "$2\Programs\DSH Switch"
!macroend

!macro customUnInit
  StrCpy $lockHandle 0
  ${If} ${isUpdated}
    Return
  ${EndIf}
  StrCpy $consent 0
  StrCpy $cache 0
  ${StdUtils.TestParameter} $0 "keep-recovery"
  StrCmp $0 "true" 0 +2
    StrCpy $consent 1
  System::Call 'kernel32::GetCurrentProcessId() i.r0'
  !insertmacro setEnv DSHS_OWNER_PID "$0"
  !insertmacro setEnv DSHS_UNINSTALL_DIR "$INSTDIR"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File "$%DSH_PACKAGE_SESSION%\Gate.exe"
  File "${PROJECT_DIR}\installer\offline-recovery\RECOVERY.*.txt"
  ClearErrors
  ExecWait '"$PLUGINSDIR\Gate.exe" install-tree "$INSTDIR"' $0
  IfErrors unsafeTree
  StrCmp $0 0 safeTree
  unsafeTree:
    SetErrorLevel 25
    Quit
  safeTree:
  StrCpy $initial "UNRECOVERABLE_BINARY_MISSING"
  IfFileExists "$INSTDIR\DSH Switch.exe" 0 checked
  IfFileExists "$INSTDIR\resources\engine\cli.cjs" 0 checked
  IfFileExists "$INSTDIR\resources\engine\win-helper.exe" 0 checked
  nsExec::ExecToStack '"$PLUGINSDIR\Gate.exe" check'
  Pop $0
  Pop $initial
  StrCmp $0 0 checked
  StrCpy $initial "UNRECOVERABLE_CHECK_FAILED"
  checked:
  ${WordFind} "$initial" ":" "+1" $status
  StrCmp $status "" 0 +2
    StrCpy $status $initial
  ${If} ${Silent}
  ${AndIf} $status != "CLEAN_OFFICIAL"
  ${AndIf} $status != "NEEDS_RESTORE"
  ${AndIf} $consent != 1
    SetErrorLevel 23
    Quit
  ${EndIf}
!macroend

!macro customUnInstall
  !insertmacro setEnv DSHS_INITIAL "$initial"
  !insertmacro setEnv DSHS_CACHE "$cache"
  !insertmacro setEnv DSHS_ESCAPE "$consent"
  !insertmacro setEnv DSHS_LANGUAGE "$langTag"
  nsExec::ExecToStack '"$PLUGINSDIR\Gate.exe" commit'
  Pop $0
  Pop $1
  ${If} $0 == 0
  ${AndIf} $1 > 0
    StrCpy $lockHandle $1
  ${Else}
    StrCpy $2 "$(dsh_failed)"
    StrCmp $0 21 0 +2
      StrCpy $2 "$(dsh_busy)"
    StrCmp $0 22 0 +2
      StrCpy $2 "$(dsh_timeout)"
    MessageBox MB_ICONSTOP|MB_OK "$2" /SD IDOK
    SetErrorLevel 24
    Abort
  ${EndIf}
!macroend
