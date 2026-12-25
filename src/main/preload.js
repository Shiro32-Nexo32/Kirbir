const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('kirbyAPI', {
  getFilePath: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return file?.path || '';
    }
  },
  getInitialState: () => ipcRenderer.invoke('app:get-state'),
  setWindowMode: (mode) => ipcRenderer.send('window:set-mode', mode),
  setIgnoreMouse: (ignore) => ipcRenderer.send('window:ignore-mouse', ignore),
  saveSettings: (settings) => ipcRenderer.invoke('settings:save', settings),
  openSettingsPopup: () => ipcRenderer.invoke('settings:open-popup'),
  exportProfile: () => ipcRenderer.invoke('settings:export-profile'),
  importProfile: () => ipcRenderer.invoke('settings:import-profile'),
  openWinLabPopup: () => ipcRenderer.invoke('winlab:open-popup'),
  getWindowsTweaks: () => ipcRenderer.invoke('winlab:get'),
  setWindowsTweaks: (payload) => ipcRenderer.invoke('winlab:set', payload),
  restartExplorer: () => ipcRenderer.invoke('winlab:restart-explorer'),
  openBluetoothPopup: () => ipcRenderer.invoke('bt:open-popup'),
  listPairedBluetooth: () => ipcRenderer.invoke('bt:list-paired'),
  connectBluetooth: (address) => ipcRenderer.invoke('bt:connect', address),
  disconnectBluetooth: (address) => ipcRenderer.invoke('bt:disconnect', address),
  scanNearbyBluetooth: () => ipcRenderer.invoke('bt:scan-nearby'),
  pairBluetooth: (deviceId) => ipcRenderer.invoke('bt:pair', deviceId),
  saveModes: (modes) => ipcRenderer.invoke('modes:save', modes),
  openModeEditor: (modeId) => ipcRenderer.invoke('modes:open-editor', modeId),
  activateMode: (modeId, sleepOptions) => ipcRenderer.invoke('mode:activate', modeId, sleepOptions),
  stopMode: () => ipcRenderer.invoke('mode:stop'),
  cancelSleepTimer: () => ipcRenderer.invoke('sleep:cancel'),

  openUrl: (url) => ipcRenderer.invoke('system:open-url', url),
  getInstalledApps: () => ipcRenderer.invoke('system:installed-apps'),
  panicMinimize: () => ipcRenderer.invoke('system:panic'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  quitApp: () => ipcRenderer.invoke('app:quit'),
  killApp: (target) => ipcRenderer.invoke('watcher:kill-app', target),
  ignoreIdleApp: (name) => ipcRenderer.invoke('watcher:ignore-idle', name),
  ignoreIdleAppScoped: (name, scope, modeId) => ipcRenderer.invoke('watcher:ignore-idle-scope', { name, scope, modeId }),
  snoozeForbiddenApp: (name) => ipcRenderer.invoke('watcher:snooze-forbidden', name),

  getAudioStatus: () => ipcRenderer.invoke('audio:status'),
  setMasterVolume: (val) => ipcRenderer.invoke('audio:set-master', val),
  toggleMicMute: () => ipcRenderer.invoke('audio:toggle-mic'),
  setAppVolume: (pid, val) => ipcRenderer.invoke('audio:set-app', pid, val),
  switchAudioDevice: (id) => ipcRenderer.invoke('audio:switch-device', id),
  sendMediaKey: (key) => ipcRenderer.invoke('audio:media-key', key),

  captureClipboard: () => ipcRenderer.invoke('clipboard:capture'),
  openClipboardPopup: () => ipcRenderer.invoke('clipboard:open-popup'),
  addClipboardItem: (text, label) => ipcRenderer.invoke('clipboard:add', text, label),
  copyClipboardItem: (item) => ipcRenderer.invoke('clipboard:copy', item),
  pinClipboardItem: (id) => ipcRenderer.invoke('clipboard:pin', id),
  deleteClipboardItem: (id) => ipcRenderer.invoke('clipboard:delete', id),
  reorderClipboard: (orderedIds) => ipcRenderer.invoke('clipboard:reorder', orderedIds),
  clearUnpinnedClipboard: () => ipcRenderer.invoke('clipboard:clear-unpinned'),

  addReminder: (rem) => ipcRenderer.invoke('reminders:add', rem),
  deleteReminder: (id) => ipcRenderer.invoke('reminders:delete', id),

  getSystemStats: () => ipcRenderer.invoke('stats:get'),
  openStatsPopup: () => ipcRenderer.invoke('stats:open-popup'),

  openMobilePopup: () => ipcRenderer.invoke('mobile:open-popup'),
  getMobileQr: () => ipcRenderer.invoke('mobile:get-qr'),
  sendFileToMobile: (filePath) => ipcRenderer.invoke('mobile:send-file-to-phone', filePath),

  openOnboardingPopup: () => ipcRenderer.invoke('onboarding:open-popup'),
  startGuidedTour: () => ipcRenderer.invoke('onboarding:start-tour'),
  tourGoToStep: (stepInfo) => ipcRenderer.invoke('tour:go-step', stepInfo),
  endTour: () => ipcRenderer.invoke('tour:end'),

  openItemDetailPopup: (payload) => ipcRenderer.invoke('detail:open-popup', payload),
  getItemDetail: () => ipcRenderer.invoke('detail:get-item'),
  onItemDetailUpdate: (cb) => ipcRenderer.on('detail:update', (_e, payload) => cb(payload)),

  pickGoogleCreds: () => ipcRenderer.invoke('google:pick-creds'),
  loginGoogle: () => ipcRenderer.invoke('google:login'),
  logoutGoogle: () => ipcRenderer.invoke('google:logout'),
  listDrive: (folderId) => ipcRenderer.invoke('drive:list', folderId),
  uploadToDrive: (id, localPath, folderId) => ipcRenderer.invoke('drive:upload', id, localPath, folderId),

  refreshCalendar: () => ipcRenderer.invoke('calendar:refresh'),
  addLocalEvent: (event) => ipcRenderer.invoke('calendar:add-local', event),
  deleteLocalEvent: (id, source) => ipcRenderer.invoke('calendar:delete-local', id, source),
  exportEventIcs: (event) => ipcRenderer.invoke('calendar:export-ics', event),
  openEventInGoogle: (event) => ipcRenderer.invoke('calendar:open-google', event),

  openKirbyFolder: () => ipcRenderer.invoke('assets:open-kirby-folder'),
  reloadKirbyAssets: () => ipcRenderer.invoke('assets:list-kirby'),
  openSoundsFolder: () => ipcRenderer.invoke('assets:open-sounds-folder'),

  refreshNotifications: () => ipcRenderer.invoke('notifications:refresh'),
  clearNotifications: () => ipcRenderer.invoke('notifications:clear'),
  dismissNotification: (id) => ipcRenderer.invoke('notifications:dismiss', id),
  openNotificationsPopup: (opts) => ipcRenderer.invoke('notifications:open-popup', opts),
  getNotificationsConfigData: () => ipcRenderer.invoke('notifications:get-data'),
  saveNotificationsConfig: (payload) => ipcRenderer.invoke('notifications:save-config', payload),
  muteWindowsNotifApp: (appName) => ipcRenderer.invoke('notifications:mute-win-app', appName),
  openNotifDetailPopup: (payload) => ipcRenderer.invoke('notif-detail:open', payload),
  getNotifDetail: () => ipcRenderer.invoke('notif-detail:get'),
  onNotifDetailUpdate: (cb) => ipcRenderer.on('notif-detail:update', (_e, payload) => cb(payload)),

  saveQuickApps: (apps) => ipcRenderer.invoke('quick-apps:save', apps),
  launchQuickApp: (name) => ipcRenderer.invoke('quick-apps:launch', name),

  getQuickStatus: () => ipcRenderer.invoke('quick:status'),
  toggleDnd: (enabled) => ipcRenderer.invoke('quick:toggle-dnd', enabled),
  toggleWifi: () => ipcRenderer.invoke('quick:toggle-wifi'),
  openWifiSettings: () => ipcRenderer.invoke('quick:open-wifi'),
  openBluetoothSettings: () => ipcRenderer.invoke('quick:open-bluetooth'),
  setBrightness: (val) => ipcRenderer.invoke('quick:set-brightness', val),

  addShelfFiles: (files) => ipcRenderer.invoke('shelf:add', files),
  openShelfFile: (filePath) => ipcRenderer.invoke('shelf:open', filePath),
  revealShelfFile: (filePath) => ipcRenderer.invoke('shelf:reveal', filePath),
  startShelfDrag: (filePath) => ipcRenderer.send('shelf:start-drag', filePath),
  removeShelfFile: (id) => ipcRenderer.invoke('shelf:remove', id),

  pickPinnedFolder: () => ipcRenderer.invoke('folder:pick'),
  listFolder: (dirPath) => ipcRenderer.invoke('folder:list', dirPath),
  moveShelfToFolder: (id, srcPath, destDir) => ipcRenderer.invoke('folder:move-from-shelf', id, srcPath, destDir),

  addPinnedWeb: (title, url) => ipcRenderer.invoke('webs:add', title, url),
  removePinnedWeb: (id) => ipcRenderer.invoke('webs:remove', id),

  saveQuickNote: (text) => ipcRenderer.invoke('notes:save', text),
  openNotePopup: (noteId) => ipcRenderer.invoke('notes:open-popup', noteId),
  getPendingNoteId: () => ipcRenderer.invoke('notes:get-pending-id'),
  onNoteLoadId: (cb) => ipcRenderer.on('notes:load-id', (_e, id) => cb(id)),
  saveNoteItem: (note) => ipcRenderer.invoke('notes:save-item', note),
  deleteNoteItem: (id) => ipcRenderer.invoke('notes:delete-item', id),
  exportNoteTxt: (note) => ipcRenderer.invoke('notes:export-txt', note),
  sendNoteToMobile: (note) => ipcRenderer.invoke('notes:send-to-mobile', note),
  jumpToCalendarDate: (isoDate) => ipcRenderer.invoke('notes:jump-to-date', isoDate),
  addTodo: (text) => ipcRenderer.invoke('todos:add', text),
  openTaskPopup: () => ipcRenderer.invoke('tasks:open-popup'),
  toggleTodo: (id) => ipcRenderer.invoke('todos:toggle', id),
  deleteTodo: (id) => ipcRenderer.invoke('todos:delete', id),
  clearDoneTodos: () => ipcRenderer.invoke('todos:clear-done'),

  startPomodoro: (minutes) => ipcRenderer.invoke('pomodoro:start', minutes),
  stopPomodoro: () => ipcRenderer.invoke('pomodoro:stop'),
  refreshWeather: () => ipcRenderer.invoke('weather:refresh'),

  onStateUpdate: (cb) => ipcRenderer.on('state:update', (_e, payload) => cb(payload)),
  onTimerTick: (cb) => ipcRenderer.on('state:tick', (_e, payload) => cb(payload)),
  onAlert: (cb) => ipcRenderer.on('alert:push', (_e, alert) => cb(alert)),
  onToggleExpand: (cb) => ipcRenderer.on('window:toggle-expand', () => cb()),
  onJumpToDate: (cb) => ipcRenderer.on('ui:jump-date', (_e, isoDate) => cb(isoDate)),
  onTourSubview: (cb) => ipcRenderer.on('ui:tour-subview', (_e, payload) => cb(payload))
});
