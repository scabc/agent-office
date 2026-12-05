import type { OfficeAnimEngine } from './animStateMachine';
import type { OfficeLayout } from './layout';
import type { RenderSelectionState } from './renderer';

export interface OfficeSceneThemeOverride {
  nightOverlayAlpha?: number;
  palette?: Partial<Record<string, string>>;
}

export interface OfficeSceneOverlayContext {
  ctx: CanvasRenderingContext2D;
  layout: OfficeLayout;
  engine: OfficeAnimEngine;
  selection: RenderSelectionState;
  nowMs: number;
}

export type OfficeSceneOverlayHook = (context: OfficeSceneOverlayContext) => void;

const overlayHooks = new Map<string, OfficeSceneOverlayHook>();
let activeThemeOverride: OfficeSceneThemeOverride | null = null;

export function registerSceneOverlay(id: string, hook: OfficeSceneOverlayHook): () => void {
  overlayHooks.set(id, hook);
  return () => {
    if (overlayHooks.get(id) === hook) {
      overlayHooks.delete(id);
    }
  };
}

export function hasSceneOverlayHooks(): boolean {
  return overlayHooks.size > 0;
}

export function runSceneOverlayHooks(context: OfficeSceneOverlayContext): void {
  if (overlayHooks.size === 0) return;
  for (const hook of overlayHooks.values()) {
    try {
      hook(context);
    } catch {
      // isolate scene extension draw failures
    }
  }
}

export function setSceneThemeOverride(override: OfficeSceneThemeOverride | null): void {
  activeThemeOverride = override;
}

export function getSceneThemeOverride(): OfficeSceneThemeOverride | null {
  return activeThemeOverride;
}

export function clearSceneExtensions(): void {
  overlayHooks.clear();
  activeThemeOverride = null;
}
