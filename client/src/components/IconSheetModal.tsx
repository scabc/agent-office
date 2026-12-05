import React, { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useOfficeStore } from '../store/useOfficeStore';
import { CloseIcon, GridIcon, ICON_SHEET_ITEMS, LogoMarkIcon, type IconSheetEntry } from './icons';

const CATEGORY_LABEL: Record<IconSheetEntry['category'], string> = {
  brand: '品牌标志 (Brand)',
  navigation: '一级功能分区 (4 Zones)',
  workspace: '核心模块与导航 (Workspace)',
  composer: '对话输入区 (Composer)',
  status: '状态伴随标识 (Status Companions)',
  controls: '视口与界面控制 (Controls)',
};

const CATEGORIES: IconSheetEntry['category'][] = [
  'brand',
  'navigation',
  'workspace',
  'composer',
  'status',
  'controls',
];

export const IconSheetModal: React.FC<{ standalone?: boolean }> = ({ standalone = false }) => {
  const { showIconSheet, setShowIconSheet, uiTheme } = useOfficeStore(
    useShallow((s) => ({
      showIconSheet: s.showIconSheet,
      setShowIconSheet: s.setShowIconSheet,
      uiTheme: s.settings.uiTheme,
    })),
  );
  const [previewActive, setPreviewActive] = useState(false);

  if (!standalone && !showIconSheet) return null;

  const content = (
    <div
      className={
        standalone
          ? 'min-h-screen w-full bg-[var(--ao-shell-bg)] p-4'
          : 'ao-surface-modal ao-enter-modal w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden'
      }
    >
      {/* Header */}
      <div
        className={`${
          standalone ? 'ao-surface-card mb-3 rounded-[16px]' : 'border-b border-[var(--ao-border-subtle)]'
        } px-5 py-3 flex flex-wrap items-center justify-between gap-4 shrink-0`}
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-[11px] bg-[#18181B] text-white flex items-center justify-center shadow-xs">
            <LogoMarkIcon size={20} active />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-[15px] font-semibold text-gray-900">
                Agent Office 自定义图标规范表 (24×24 Optical Grid)
              </h2>
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-200/70 ao-tabular">
                {ICON_SHEET_ITEMS.length} 枚纯内联 SVG
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              统一 24×24 构图网格 · 1.75px 圆头描边 · 2px 光学安全边距 · 零第三方图标库混用 · 当前主题：
              {uiTheme === 'classic' ? '经典 (Classic)' : '水晶 (Crystal)'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="ao-segmented">
            <button
              type="button"
              data-active={!previewActive}
              onClick={() => setPreviewActive(false)}
              className="ao-segmented-item"
            >
              线框常态 (Line)
            </button>
            <button
              type="button"
              data-active={previewActive}
              onClick={() => setPreviewActive(true)}
              className="ao-segmented-item"
            >
              激活填充态 (Active)
            </button>
          </div>

          {!standalone && (
            <button
              type="button"
              onClick={() => setShowIconSheet(false)}
              aria-label="关闭图标规范表"
              className="ao-btn ao-btn-ghost ao-btn-icon"
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Grid Specs & Specimens */}
      <div className={standalone ? 'space-y-3' : 'p-6 overflow-y-auto space-y-5 flex-1'}>
        <div className="ao-kpi-tile px-4 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-gray-600">
          <span className="inline-flex items-center gap-2 font-medium text-gray-800">
            <GridIcon size={15} className="text-indigo-600" />
            <span>构造参数：viewBox=&quot;0 0 24 24&quot; · strokeWidth=&quot;1.75&quot; · strokeLinecap=&quot;round&quot; · active 填色 14%–20% 不透明度</span>
          </span>
          <span className="text-[11px] font-mono text-gray-500 ao-tabular">
            28px Specimen + 14px UI Scale
          </span>
        </div>

        {CATEGORIES.map((cat) => {
          const items = ICON_SHEET_ITEMS.filter((it) => it.category === cat);
          if (items.length === 0) return null;
          return (
            <section key={cat} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-gray-700 tracking-wide">
                  {CATEGORY_LABEL[cat]}
                </h3>
                <span className="text-[11px] text-gray-400 ao-tabular">{items.length} 枚</span>
              </div>

              <div
                className={
                  standalone
                    ? 'grid grid-cols-5 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10 gap-2'
                    : 'grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5'
                }
              >
                {items.map((item) => {
                  const Glyph = item.Component;
                  const showFill = previewActive && item.supportsActive;
                  return (
                    <div
                      key={item.key}
                      className="ao-surface-card p-2 flex flex-col items-center text-center gap-1.5"
                    >
                      {/* 24x24 optical guide cell */}
                      <div className="relative w-11 h-11 rounded-[9px] ao-icon-grid border border-[var(--ao-border-edge)] flex items-center justify-center text-gray-900">
                        <svg
                          viewBox="0 0 24 24"
                          className="absolute inset-0 w-full h-full pointer-events-none text-indigo-500/20"
                          fill="none"
                        >
                          <rect x="3" y="3" width="18" height="18" rx="2" stroke="currentColor" strokeWidth="0.35" strokeDasharray="1 1" />
                          <path d="M12 0V24M0 12H24" stroke="currentColor" strokeWidth="0.25" />
                        </svg>
                        <Glyph size={28} active={showFill} />
                      </div>

                      <div className="w-full space-y-0.5">
                        <div className="flex items-center justify-center gap-1 text-gray-800">
                          <Glyph size={12} active={showFill} />
                          <span className="text-[10.5px] font-medium truncate">{item.label}</span>
                        </div>
                        <div className="flex items-center justify-center gap-1 text-[9px] font-mono text-gray-400">
                          <span className="truncate">{item.key}</span>
                          {item.supportsActive && (
                            <span className="px-1 rounded bg-black/[0.05] text-gray-500 shrink-0">act</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );

  if (standalone) {
    return content;
  }

  return (
    <div
      onClick={() => setShowIconSheet(false)}
      className="fixed inset-0 z-50 bg-[var(--ao-scrim)] backdrop-blur-[3px] flex items-center justify-center p-4"
    >
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-5xl flex justify-center">
        {content}
      </div>
    </div>
  );
};
