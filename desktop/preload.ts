import { contextBridge } from 'electron';

contextBridge.exposeInMainWorld('agentOfficeDesktop', {
  isDesktop: true,
  platform: process.platform,
});
