import path from "node:path";
import { createComputerUsePermissions } from "./computer-use-permissions.mjs";
import { createComputerUseSettings, DEFAULT_COMPUTER_USE_SETTINGS } from "./computer-use-settings.mjs";

export function installComputerUse({
  ipcMain,
  localOnly,
  app,
  systemPreferences,
  desktopCapturer,
  openPrivacySettings,
  askForMicrophone,
  connection,
  cuaPermissionsStatus,
  resolveBinary,
  restartCua,
  remote = false,
}) {
  const isRemote = () => (typeof remote === "function" ? Boolean(remote()) : Boolean(remote));
  const settings = createComputerUseSettings({
    file: path.join(app.getPath("userData"), "computer-use.json"),
  });
  const permissions = createComputerUsePermissions({
    platform: process.platform,
    systemPreferences,
    desktopCapturer,
    connection,
    wantEmbedded: process.platform === "win32" || app.isPackaged || process.env.OPENMAUSBOT_CUA_EMBEDDED === "1",
    resolveBinary,
    cuaPermissionsStatus,
    openPrivacySettings,
    askForMicrophone,
    restartCua,
    appVersion: typeof app.getVersion === "function" ? app.getVersion() : "",
    getSettings: () => settings.get(),
    remote,
  });

  ipcMain.handle("computer-use:get", localOnly("computer-use:get", () => (isRemote() ? DEFAULT_COMPUTER_USE_SETTINGS : settings.get())));
  ipcMain.handle("computer-use:save", localOnly("computer-use:save", (_event, patch) => {
    if (isRemote()) throw new Error("Computer use settings are unavailable while driving another computer");
    return settings.save(patch);
  }));
  ipcMain.handle("computer-use:probe", localOnly("computer-use:probe", () => permissions.probe()));
  ipcMain.handle("computer-use:request", localOnly("computer-use:request", (_event, id) => permissions.request(id)));
  ipcMain.handle("computer-use:status", localOnly("computer-use:status", () => permissions.status()));
  ipcMain.handle("computer-use:restart", localOnly("computer-use:restart", () => permissions.restart()));
  ipcMain.handle("computer-use:diagnostics", localOnly("computer-use:diagnostics", () => permissions.diagnostics()));

  return Object.freeze({ settings, permissions });
}
