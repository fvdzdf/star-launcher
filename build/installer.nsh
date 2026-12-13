; ------------------------------------------------------------------

; Custom installer hook (electron-builder includes build/installer.nsh

; automatically when the file exists).

; Runs as customInstall --- after copying files, shortcuts and registry,

; before starting the app. The installer runs elevated (perMachine), so

; we can patch resources of the installed executable here.

;

; Why: the regular rcedit step at build time corrupts the NSIS archive

; in this environment (truncates it to ~134 KB => "NSIS Error:

; installer integrity check has failed"). Instead rcedit + icon are

; bundled as extraResources and applied to the installed app exe right

; after installation.

;

; If you bump the version: keep ProductVersion/FileVersion in sync with

; package.json (this file is cosmetic metadata only --- the UI shows the

; real version from version.json).

; ------------------------------------------------------------------



!macro customInstall

  ${If} ${FileExists} "$INSTDIR\Resources\rcedit\rcedit-x64.exe"

    ExecWait '"$INSTDIR\Resources\rcedit\rcedit-x64.exe" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" --set-version-string ProductName "Star Launcher" --set-version-string FileDescription "Star Launcher" --set-version-string ProductVersion "1.2.6" --set-version-string FileVersion "1.2.6" --set-version-string InternalName "StarLauncher" --set-icon "$INSTDIR\Resources\rcedit\launcher.ico"'

  ${EndIf}

!macroend