import { contextBridge, ipcRenderer } from 'electron';
import type { DesktopNativeBridge } from '../shared/extensions.ts';

const bridge: DesktopNativeBridge = {
  isDesktop: true,
  platform: process.platform,
  bridgeVersion: 1,
  capabilities: {
    pickDirectory: true,
    notify: false,
    openPath: false,
  },
  pickDirectory: () => ipcRenderer.invoke('ao:pick-directory') as Promise<string | null>,
};

contextBridge.exposeInMainWorld('agentOfficeDesktop', bridge);
