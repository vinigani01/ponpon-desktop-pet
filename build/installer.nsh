; Ponpon Windows NSIS Installer Lifecycle Hooks
; Distinguishes genuine fresh NSIS installations from upgrades/reinstalls
; and preserves per-user onboarding/app data across updates and uninstalls.

!ifndef BUILD_UNINSTALLER
  Var PonponExistingInstallDetected

  !macro customInit
    StrCpy $PonponExistingInstallDetected "0"
    ${If} ${FileExists} "$INSTDIR\Ponpon.exe"
      StrCpy $PonponExistingInstallDetected "1"
    ${EndIf}
  !macroend

  !macro customInstall
    SetShellVarContext current
    CreateDirectory "$APPDATA\PonponDesktopPet"

    ${IfNot} ${FileExists} "$APPDATA\PonponDesktopPet\first-arrival-state.json"
      ${If} $PonponExistingInstallDetected == "1"
        ClearErrors
        FileOpen $0 "$APPDATA\PonponDesktopPet\install-receipt.json" w
        ${IfNot} ${Errors}
          FileWrite $0 '{"upgradedExistingInstall":true,"freshInstallPending":false}'
          FileClose $0
        ${EndIf}
      ${Else}
        ClearErrors
        FileOpen $0 "$APPDATA\PonponDesktopPet\install-receipt.json" w
        ${IfNot} ${Errors}
          FileWrite $0 '{"upgradedExistingInstall":false,"freshInstallPending":true}'
          FileClose $0
        ${EndIf}
      ${EndIf}
    ${ElseIf} $PonponExistingInstallDetected != "1"
      ${IfNot} ${FileExists} "$APPDATA\PonponDesktopPet\install-receipt.json"
        ClearErrors
        FileOpen $0 "$APPDATA\PonponDesktopPet\install-receipt.json" w
        ${IfNot} ${Errors}
          FileWrite $0 '{"upgradedExistingInstall":false,"freshInstallPending":true}'
          FileClose $0
        ${EndIf}
      ${EndIf}
    ${EndIf}

    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  !macroend
!endif
