import type React from 'react';
import type { DesktopNativeBridge } from '@shared/extensions';
import type { Message } from '@shared/types';

declare global {
  interface Window {
    agentOfficeDesktop?: DesktopNativeBridge;
  }
}

export interface UiZoneExtension {
  id: string;
  label: string;
  order?: number;
  render: () => React.ReactNode;
}

export interface UiSlashCommandExtension {
  cmd: string;
  title: string;
  desc: string;
}

export interface UiMessageCardExtension {
  kind: string;
  render: (message: Message) => React.ReactNode;
}

export interface UiSettingsSectionExtension {
  id: string;
  label: string;
  render: () => React.ReactNode;
}

const uiZones = new Map<string, UiZoneExtension>();
const uiSlashCommands = new Map<string, UiSlashCommandExtension>();
const uiMessageCards = new Map<string, UiMessageCardExtension>();
const uiSettingsSections = new Map<string, UiSettingsSectionExtension>();

export function registerUiZone(zone: UiZoneExtension): () => void {
  uiZones.set(zone.id, zone);
  return () => {
    if (uiZones.get(zone.id) === zone) uiZones.delete(zone.id);
  };
}

export function registerUiSlashCommand(cmd: UiSlashCommandExtension): () => void {
  const key = cmd.cmd.trim().toLowerCase();
  uiSlashCommands.set(key, cmd);
  return () => {
    if (uiSlashCommands.get(key) === cmd) uiSlashCommands.delete(key);
  };
}

export function registerUiMessageCard(card: UiMessageCardExtension): () => void {
  uiMessageCards.set(card.kind, card);
  return () => {
    if (uiMessageCards.get(card.kind) === card) uiMessageCards.delete(card.kind);
  };
}

export function registerUiSettingsSection(section: UiSettingsSectionExtension): () => void {
  uiSettingsSections.set(section.id, section);
  return () => {
    if (uiSettingsSections.get(section.id) === section) uiSettingsSections.delete(section.id);
  };
}

export function getRegisteredUiZones(): UiZoneExtension[] {
  return Array.from(uiZones.values()).sort((a, b) => (a.order ?? 100) - (b.order ?? 100));
}

export function getRegisteredUiSlashCommands(): UiSlashCommandExtension[] {
  return Array.from(uiSlashCommands.values());
}

export function getRegisteredUiMessageCard(kind: string): UiMessageCardExtension | undefined {
  return uiMessageCards.get(kind);
}

export function getRegisteredUiSettingsSections(): UiSettingsSectionExtension[] {
  return Array.from(uiSettingsSections.values());
}

export function resetUiExtensions(): void {
  uiZones.clear();
  uiSlashCommands.clear();
  uiMessageCards.clear();
  uiSettingsSections.clear();
}
