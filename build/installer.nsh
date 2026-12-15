; Ponpon Windows NSIS Installer Lifecycle Hooks
; Preserves per-user onboarding/app data across upgrades and reinstalls.

!ifndef BUILD_UNINSTALLER
  Var PonponExistingInstallDetected

  !macro customInit
    StrCpy $PonponExistingInstallDetected "0"
    IfFileExists "$INSTDIR\Ponpon.exe" 0 +2
      StrCpy $PonponExistingInstallDetected "1"
  !macroend

  !macro customInstall
    ; If upgrading over an existing installation for a user who predated first-arrival-state.json,
    ; leave a per-user upgrade marker in %APPDATA%\PonponDesktopPet without modifying $INSTDIR
    ; (so other Windows user profiles still experience a fresh arrival on their first launch).
    StrCmp $PonponExistingInstallDetected "1" 0 _ponpon_done_install
    IfFileExists "$APPDATA\PonponDesktopPet\first-arrival-state.json" _ponpon_done_install 0
      CreateDirectory "$APPDATA\PonponDesktopPet"
      ClearErrors
      FileOpen $0 "$APPDATA\PonponDesktopPet\install-receipt.json" w
      IfErrors _ponpon_done_install
      FileWrite $0 '{"upgradedExistingInstall":true}'
      FileClose $0
    _ponpon_done_install:
  !macroend
!endif
