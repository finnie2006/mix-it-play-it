; Extra steps for the Windows installer (electron-builder picks this file up from assets/).
;  - an options page: start with Windows, and a firewall rule for the network dashboard
;  - on uninstall: remove those again, and ask whether settings, logs and voice tracks go too
; Updates skip the page and keep what was chosen at the first install.

!include nsDialogs.nsh
!include LogicLib.nsh

!define FIREWALL_RULE "${PRODUCT_NAME}"
; The app was called this until 3.0.0: its autostart shortcut, firewall rule and data folders
; carry that name and point at its old .exe
!define OLD_PRODUCT_NAME "X-Air Radio Control"
!define OLD_PACKAGE_NAME "xair-radio-control"

!ifndef BUILD_UNINSTALLER
  Var OptionsDialog
  Var AutostartBox
  Var FirewallBox
  Var WantAutostart
  Var WantFirewall
  Var IsAdmin

  !macro customInit
    StrCpy $WantAutostart ${BST_UNCHECKED}
    StrCpy $WantFirewall ${BST_CHECKED}
  !macroend

  !macro customPageAfterChangeDir
    Page custom OptionsPageShow OptionsPageLeave

    Function OptionsPageShow
      ${if} ${isUpdated}
        Abort
      ${endif}
      UserInfo::GetAccountType
      Pop $IsAdmin

      !insertmacro MUI_HEADER_TEXT "Studio options" "How ${PRODUCT_NAME} fits into the studio computer."
      nsDialogs::Create 1018
      Pop $OptionsDialog
      ${if} $OptionsDialog == error
        Abort
      ${endif}

      ${NSD_CreateCheckbox} 0 0 100% 12u "Start ${PRODUCT_NAME} when Windows starts"
      Pop $AutostartBox
      ${NSD_SetState} $AutostartBox $WantAutostart
      ${NSD_CreateLabel} 12u 13u 100% 20u "Useful on a dedicated studio PC: the mixer control and the playout are ready after a power cut or restart."

      ${NSD_CreateCheckbox} 0 42u 100% 12u "Allow the dashboard and tablets on the network (Windows Firewall)"
      Pop $FirewallBox
      ${NSD_CreateLabel} 12u 55u 100% 28u "Adds an inbound rule for private and domain networks, so the remote dashboard and Mixing Station tablets can reach the bridge. Removed again on uninstall."
      ${if} $IsAdmin == "Admin"
        ${NSD_SetState} $FirewallBox $WantFirewall
      ${else}
        ${NSD_SetState} $FirewallBox ${BST_UNCHECKED}
        EnableWindow $FirewallBox 0
        ${NSD_CreateLabel} 12u 84u 100% 20u "Needs an installation for all users (administrator). Windows asks itself the first time the app listens on the network."
      ${endif}

      nsDialogs::Show
    FunctionEnd

    Function OptionsPageLeave
      ${NSD_GetState} $AutostartBox $WantAutostart
      ${NSD_GetState} $FirewallBox $WantFirewall
    FunctionEnd
  !macroend

  !macro customInstall
    ; Over a version from before the rename (update or a new install over it): the old
    ; shortcut and rule point at an .exe that is gone, so move them to the new name
    ${if} ${FileExists} "$SMSTARTUP\${OLD_PRODUCT_NAME}.lnk"
      Delete "$SMSTARTUP\${OLD_PRODUCT_NAME}.lnk"
      CreateShortCut "$SMSTARTUP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    ${endif}
    nsExec::Exec 'netsh advfirewall firewall show rule name="${OLD_PRODUCT_NAME}"'
    Pop $0
    ${if} $0 == 0
      ; Needs administrator; otherwise Windows asks itself the first time the app listens
      nsExec::Exec 'netsh advfirewall firewall delete rule name="${OLD_PRODUCT_NAME}"'
      Pop $0
      ${if} $0 == 0
        nsExec::Exec 'netsh advfirewall firewall delete rule name="${FIREWALL_RULE}"'
        Pop $0
        nsExec::Exec 'netsh advfirewall firewall add rule name="${FIREWALL_RULE}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=private,domain'
        Pop $0
      ${endif}
    ${endif}
    ${ifNot} ${isUpdated}
      ${if} $WantAutostart == ${BST_CHECKED}
        CreateShortCut "$SMSTARTUP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
      ${endif}
      ${if} $WantFirewall == ${BST_CHECKED}
      ${andIf} $IsAdmin == "Admin"
        ; Delete first so a reinstall does not add the rule twice
        nsExec::Exec 'netsh advfirewall firewall delete rule name="${FIREWALL_RULE}"'
        Pop $0
        nsExec::Exec 'netsh advfirewall firewall add rule name="${FIREWALL_RULE}" dir=in action=allow program="$INSTDIR\${APP_EXECUTABLE_FILENAME}" enable=yes profile=private,domain'
        Pop $0
      ${endif}
    ${endif}
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    Delete "$SMSTARTUP\${PRODUCT_NAME}.lnk"
    Delete "$SMSTARTUP\${OLD_PRODUCT_NAME}.lnk"
    ; Only works when uninstalling as administrator; harmless otherwise
    nsExec::Exec 'netsh advfirewall firewall delete rule name="${FIREWALL_RULE}"'
    Pop $0
    nsExec::Exec 'netsh advfirewall firewall delete rule name="${OLD_PRODUCT_NAME}"'
    Pop $0

    ; Settings, as-run logs and recorded voice tracks live in %APPDATA%; keep them unless asked
    IfSilent keepData
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also remove the settings, as-run logs and recorded voice tracks of ${PRODUCT_NAME}?$\r$\n$\r$\nChoose No to keep them for a later installation." IDNO keepData
      SetShellVarContext current
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
      RMDir /r "$APPDATA\${PRODUCT_NAME}"
      ; A folder from before the rename that could not be moved
      RMDir /r "$APPDATA\${OLD_PACKAGE_NAME}"
      RMDir /r "$APPDATA\${OLD_PRODUCT_NAME}"
    keepData:
  ${endif}
!macroend
