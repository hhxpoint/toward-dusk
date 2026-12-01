// The desktop client: a plain Electron shell around the built web version. It remembers its window, starts
// full screen from the second run on, and keeps the game's own input handling (no menus, no chrome).
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const statePath = () => path.join(app.getPath('userData'), 'window.json');
const loadState = () => {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
  } catch {
    return { width: 1280, height: 760 };
  }
};
const saveState = (win) => {
  try {
    const b = win.getNormalBounds ? win.getNormalBounds() : win.getBounds();
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(statePath(), JSON.stringify({ ...b, maximized: win.isMaximized() }));
  } catch {
    /* a lost window position is not worth a crash */
  }
};

let win = null;

function create() {
  const st = loadState();
  win = new BrowserWindow({
    width: st.width || 1280,
    height: st.height || 760,
    x: st.x,
    y: st.y,
    minWidth: 640,
    minHeight: 400,
    backgroundColor: '#f6eedf',
    title: '一路向晚',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      // the game is pure WebGL + WebAudio, no remote content
      webSecurity: true,
    },
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'dist', 'index.html'));
  win.once('ready-to-show', () => {
    if (st.maximized) win.maximize();
    win.show();
  });
  win.on('close', () => saveState(win));
  win.on('closed', () => (win = null));
  // F11 toggles full screen; a link out of the game (credits) opens in the browser
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      win.setFullScreen(!win.isFullScreen());
      e.preventDefault();
    }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });
}

app.whenReady().then(create);
app.on('window-all-closed', () => app.quit());
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) create();
});
