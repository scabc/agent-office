import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
  type MenuItemConstructorOptions,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { registerShellPathReadyWaiter } from '../server/adapters/discover.ts';
import { CURRENT_SCHEMA_VERSION } from '../server/db/schema.ts';
import { createAppServer, type AppServerInstance } from '../server/index.ts';
import { hydrateShellPathAsync, whenShellPathReady } from './env.ts';

hydrateShellPathAsync();
registerShellPathReadyWaiter(whenShellPathReady);
process.env.AGENT_OFFICE_EMBEDDED = '1';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isSmokeTest = process.env.AGENT_OFFICE_SMOKE_TEST === '1';

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverInst: AppServerInstance | null = null;
let isQuitting = false;
let closingServerPromise: Promise<void> | null = null;

function resolveClientDistDir(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'client')
    : path.resolve(__dirname, '../client');
}

function resolveTrayIconPath(): string {
  const isDarwin = process.platform === 'darwin';
  const names = isDarwin
    ? ['trayTemplate.png', 'trayTemplate@2x.png']
    : ['icon.png', 'trayTemplate@2x.png', 'trayTemplate.png'];
  const candidates = names.map((name) =>
    app.isPackaged
      ? path.join(process.resourcesPath, 'icons', name)
      : path.resolve(__dirname, '../../build-assets', name),
  );
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}

function isSameOriginUrl(targetUrl: string, serverOrigin: string): boolean {
  try {
    return new URL(targetUrl).origin === new URL(serverOrigin).origin;
  } catch {
    return false;
  }
}

function openExternalSafely(rawUrl: string): void {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      void shell.openExternal(rawUrl);
    }
  } catch {
    // ignore malformed URL
  }
}

function buildAppMenu(serverUrl: string): void {
  const template: MenuItemConstructorOptions[] = [
    ...(process.platform === 'darwin'
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const, label: '关于 Agent Office' },
              { type: 'separator' as const },
              {
                label: '在浏览器中打开',
                click: () => void shell.openExternal(serverUrl),
              },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              {
                label: '退出 Agent Office',
                accelerator: 'CmdOrCtrl+Q',
                click: () => {
                  isQuitting = true;
                  app.quit();
                },
              },
            ],
          },
        ]
      : []),
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '刷新' },
        { role: 'forceReload', label: '强制刷新' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
    {
      label: '窗口',
      submenu: [
        { role: 'minimize', label: '最小化' },
        { role: 'close', label: '关闭窗口' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(serverUrl: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 980,
    minHeight: 660,
    title: 'Agent Office',
    backgroundColor: '#F6F4EE',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  win.once('ready-to-show', () => {
    win.show();
  });

  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      win.hide();
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (e, url) => {
    if (!isSameOriginUrl(url, serverUrl)) {
      e.preventDefault();
      openExternalSafely(url);
    }
  });

  void win.loadURL(serverUrl);
  return win;
}

function createTray(serverUrl: string, port: number, dataDir: string): void {
  const iconPath = resolveTrayIconPath();
  let icon = nativeImage.createFromPath(iconPath);
  if (process.platform === 'darwin' && !icon.isEmpty()) {
    icon.setTemplateImage(true);
  }
  if (icon.isEmpty()) {
    icon = nativeImage.createEmpty();
  }

  tray = new Tray(icon);
  tray.setToolTip(`Agent Office (127.0.0.1:${port})`);

  const contextMenu = Menu.buildFromTemplate([
    { label: `Agent Office · 运行中 (127.0.0.1:${port})`, enabled: false },
    { type: 'separator' },
    {
      label: '显示主窗口',
      click: () => showMainWindow(),
    },
    {
      label: '在浏览器中打开',
      click: () => void shell.openExternal(serverUrl),
    },
    {
      label: '复制本地访问地址',
      click: () => clipboard.writeText(serverUrl),
    },
    {
      label: '打开数据目录',
      click: () => void shell.openPath(dataDir),
    },
    { type: 'separator' },
    {
      label: '退出 Agent Office',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isVisible()) {
      mainWindow.hide();
    } else {
      showMainWindow();
    }
  });
}

async function closeEmbeddedServer(): Promise<void> {
  if (!serverInst) return;
  if (!closingServerPromise) {
    closingServerPromise = serverInst.close().catch(() => {});
  }
  await closingServerPromise;
}

async function runSmokeCheck(inst: AppServerInstance): Promise<void> {
  const base = `http://127.0.0.1:${inst.port}`;
  try {
    const [healthRes, sysRes, brainRes, rootRes] = await Promise.all([
      fetch(`${base}/api/health`),
      fetch(`${base}/api/system`),
      fetch(`${base}/api/brain/status`),
      fetch(`${base}/`),
    ]);
    if (!healthRes.ok || !sysRes.ok || !brainRes.ok || !rootRes.ok) {
      throw new Error(
        `Unexpected HTTP statuses: health=${healthRes.status}, system=${sysRes.status}, brain=${brainRes.status}, root=${rootRes.status}`,
      );
    }
    const health = (await healthRes.json()) as { ok?: boolean };
    const system = (await sysRes.json()) as { schemaVersion?: number };
    const brain = (await brainRes.json()) as {
      source?: string;
      resolvedSource?: string;
      mode?: string;
      cliPreset?: string;
      detectedClis?: Array<{ id: string }>;
    };
    const html = await rootRes.text();
    if (!health.ok || system.schemaVersion !== CURRENT_SCHEMA_VERSION || !html.includes('id="root"')) {
      throw new Error(`Invalid smoke payload: ${JSON.stringify({ health, system, brain })}`);
    }
    console.log(
      `AGENT_OFFICE_SMOKE_OK ${JSON.stringify({
        port: inst.port,
        schemaVersion: system.schemaVersion,
        brainSource: brain.source,
        resolvedSource: brain.resolvedSource,
        mode: brain.mode,
        cliPreset: brain.cliPreset,
        detectedCliCount: brain.detectedClis?.length ?? 0,
      })}`,
    );
    await closeEmbeddedServer();
    app.exit(0);
  } catch (err) {
    console.error('AGENT_OFFICE_SMOKE_FAIL', err);
    await closeEmbeddedServer();
    app.exit(1);
  }
}

if (!isSmokeTest) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  } else {
    app.on('second-instance', () => {
      showMainWindow();
    });
  }
}

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('will-quit', (e) => {
  if (serverInst && !closingServerPromise) {
    e.preventDefault();
    void closeEmbeddedServer().finally(() => app.exit(0));
  }
});

app.on('window-all-closed', () => {
  // Resident tray app keeps running until user explicitly quits on all platforms
  if (isQuitting) {
    app.quit();
  }
});

app.on('activate', () => {
  showMainWindow();
});

app
  .whenReady()
  .then(async () => {
    const dataDir = process.env.AGENT_OFFICE_DATA_DIR || path.join(app.getPath('userData'), 'data');
    const clientDistDir = resolveClientDistDir();
    const preferredPort = process.env.PORT !== undefined ? Number(process.env.PORT) : 3456;

    const inst = await createAppServer({
      dataDir,
      port: Number.isFinite(preferredPort) ? preferredPort : 3456,
      host: '127.0.0.1',
      clientDistDir,
      fallbackToEphemeralPort: true,
    });
    serverInst = inst;

    if (isSmokeTest) {
      await runSmokeCheck(inst);
      return;
    }

    const serverUrl = `http://127.0.0.1:${inst.port}`;
    ipcMain.removeHandler('ao:pick-directory');
    ipcMain.handle('ao:pick-directory', async (event) => {
      if (!isSameOriginUrl(event.senderFrame?.url || '', serverUrl)) {
        return null;
      }
      const openOpts: Electron.OpenDialogOptions = {
        properties: ['openDirectory', 'createDirectory'],
      };
      const res =
        mainWindow && !mainWindow.isDestroyed()
          ? await dialog.showOpenDialog(mainWindow, openOpts)
          : await dialog.showOpenDialog(openOpts);
      if (res.canceled || res.filePaths.length === 0) return null;
      return res.filePaths[0];
    });
    buildAppMenu(serverUrl);
    mainWindow = createMainWindow(serverUrl);
    createTray(serverUrl, inst.port, inst.dataDir);
  })
  .catch((err) => {
    console.error('[Agent Office Desktop] Startup failed:', err);
    if (!isSmokeTest) {
      dialog.showErrorBox('Agent Office 启动失败', (err as Error).message || String(err));
    }
    app.exit(1);
  });
