'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DndContext, MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';
import { ArrowLeft, Check, History, Loader2, Save, Send } from 'lucide-react';
import type { FormDto, FormPaperOrientation } from '@lemail/shared-types';
import { formsApi } from '@/lib/api';
import { useDesigner } from './DesignerContext';
import { Designer } from './Designer';
import { DragOverlayWrapper } from './DragOverlayWrapper';
import { PreviewDialogBtn } from './PreviewDialogBtn';
import { RevisionHistoryModal } from './RevisionHistoryModal';
import { A4_LANDSCAPE_WIDTH, A4_PORTRAIT_WIDTH } from './layoutUtils';

const MARGIN_PRESETS = [
  { label: '여백 좁게 (28/24)', px: 28, py: 24 },
  { label: '여백 표준 (48/40)', px: 48, py: 40 },
  { label: '여백 넓게 (64/56)', px: 64, py: 56 },
] as const;

export function FormBuilder({ initialForm }: { initialForm: FormDto }) {
  const router = useRouter();
  const { elements, setElements, layoutConfig, setLayoutConfig, setSelectedElement } =
    useDesigner();
  const [form, setForm] = useState<FormDto>(initialForm);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string>('');

  const mouseSensor = useSensor(MouseSensor, {
    activationConstraint: { distance: 10 },
  });
  const touchSensor = useSensor(TouchSensor, {
    activationConstraint: { delay: 300, tolerance: 5 },
  });
  const sensors = useSensors(mouseSensor, touchSensor);

  useEffect(() => {
    setForm(initialForm);
    const initialEls = Array.isArray(initialForm.elementsJson) ? initialForm.elementsJson : [];
    setElements(initialEls);
    const maxPageIdx = initialEls.reduce((acc, el) => {
      const p = typeof el.extraAttributes?.pageIndex === 'number' ? el.extraAttributes.pageIndex : 0;
      return Math.max(acc, p);
    }, 0);
    const cfg = initialForm.layoutConfigJson ?? {};
    const orientation: FormPaperOrientation =
      cfg.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
    const resolvedLayoutConfig = {
      paperSize: 'A4' as const,
      orientation,
      pageCount: Math.max(1, cfg.pageCount ?? 1, maxPageIdx + 1),
      paperMaxWidth:
        orientation === 'LANDSCAPE' ? A4_LANDSCAPE_WIDTH : A4_PORTRAIT_WIDTH,
      paddingX: typeof cfg.paddingX === 'number' ? cfg.paddingX : 48,
      paddingY: typeof cfg.paddingY === 'number' ? cfg.paddingY : 40,
      showBorder: cfg.showBorder !== false,
    };
    setLayoutConfig(resolvedLayoutConfig);
    setSavedSnapshot(
      JSON.stringify({ elements: initialEls, layoutConfig: resolvedLayoutConfig }),
    );
    setSelectedElement(null);
    setReady(true);
  }, [initialForm, setElements, setLayoutConfig, setSelectedElement]);

  const currentSnapshot = useMemo(
    () => JSON.stringify({ elements, layoutConfig }),
    [elements, layoutConfig],
  );
  const isDirty = ready && savedSnapshot !== '' && currentSnapshot !== savedSnapshot;

  useEffect(() => {
    if (!isDirty) return;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };

    const handleDocumentClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;
      if (anchor.href === window.location.href) return;

      if (!confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 이동하시겠습니까?')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('click', handleDocumentClick, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('click', handleDocumentClick, true);
    };
  }, [isDirty]);

  const handleBackToList = useCallback(() => {
    if (
      isDirty &&
      !confirm('저장하지 않은 변경사항이 있습니다. 저장하지 않고 목록으로 이동하시겠습니까?')
    ) {
      return;
    }
    router.push('/forms');
  }, [isDirty, router]);

  const handleOrientationChange = (orientation: FormPaperOrientation) => {
    setLayoutConfig((prev) => ({
      ...prev,
      paperSize: 'A4',
      orientation,
      paperMaxWidth:
        orientation === 'LANDSCAPE' ? A4_LANDSCAPE_WIDTH : A4_PORTRAIT_WIDTH,
    }));
  };

  const handleMarginPresetChange = (key: string) => {
    const [pxStr, pyStr] = key.split(':');
    const paddingX = Number(pxStr) || 48;
    const paddingY = Number(pyStr) || 40;
    setLayoutConfig((prev) => ({
      ...prev,
      paddingX,
      paddingY,
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    setBannerError(null);
    try {
      const updated = await formsApi.updateForm(form.id, {
        elementsJson: elements,
        layoutConfigJson: layoutConfig,
      });
      setForm(updated);
      setSavedSnapshot(JSON.stringify({ elements, layoutConfig }));
      setSavedFeedback(true);
      setTimeout(() => setSavedFeedback(false), 2000);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : '양식 저장에 실패했습니다.');
    } finally {
      setSaving(false);
    }
  };

  const handlePublish = async () => {
    if (!confirm('현재 양식 구성을 저장하고 새 버전으로 발행하시겠습니까?')) {
      return;
    }
    setPublishing(true);
    setBannerError(null);
    try {
      await formsApi.updateForm(form.id, {
        elementsJson: elements,
        layoutConfigJson: layoutConfig,
      });
      const published = await formsApi.publishForm(form.id);
      setForm(published);
      setSavedSnapshot(JSON.stringify({ elements, layoutConfig }));
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : '양식 발행에 실패했습니다.');
    } finally {
      setPublishing(false);
    }
  };

  const handleRestored = (updated: FormDto) => {
    setForm(updated);
    const nextEls = Array.isArray(updated.elementsJson) ? updated.elementsJson : [];
    setElements(nextEls);
    const nextLayout = updated.layoutConfigJson ?? layoutConfig;
    if (updated.layoutConfigJson) {
      setLayoutConfig(updated.layoutConfigJson);
    }
    setSavedSnapshot(JSON.stringify({ elements: nextEls, layoutConfig: nextLayout }));
    setSelectedElement(null);
  };

  if (!ready) {
    return (
      <div className="h-[calc(100vh-3rem)] flex items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-[#0071e3]" />
      </div>
    );
  }

  const currentOrientation: FormPaperOrientation =
    layoutConfig.orientation === 'LANDSCAPE' ? 'LANDSCAPE' : 'PORTRAIT';
  const currentMarginKey = `${layoutConfig.paddingX ?? 48}:${layoutConfig.paddingY ?? 40}`;

  return (
    <DndContext sensors={sensors}>
      <div className="flex flex-col h-[calc(100vh-3rem)] w-full overflow-hidden bg-[#f5f5f7]">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-black/[0.08] bg-white px-4 sm:px-6 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleBackToList}
              className="rounded-lg p-1.5 text-[#6e6e73] hover:bg-black/[0.05] hover:text-[#1d1d1f] transition"
              title="목록으로"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold text-[#1d1d1f] truncate">{form.name}</h1>
                <span className="rounded-full bg-[#f5f5f7] border border-black/[0.08] px-2 py-0.5 text-[10px] font-mono text-[#6e6e73]">
                  v{form.currentVersion}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium border ${
                    form.status === 'PUBLISHED'
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-700 border-amber-500/20'
                  }`}
                >
                  {form.status === 'PUBLISHED' ? '발행됨' : '작성중'}
                </span>
                {isDirty && (
                  <span className="rounded-full bg-[#ff9500]/12 border border-[#ff9500]/30 px-2 py-0.5 text-[10px] font-medium text-[#b25000]">
                    수정됨
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#86868b] font-mono truncate">{form.code}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* A4 용지 방향 & 여백 컨트롤 */}
            <div className="hidden md:flex items-center gap-1.5 pr-2 border-r border-black/[0.08]">
              <div className="inline-flex rounded-lg border border-black/[0.1] bg-[#f5f5f7] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => handleOrientationChange('PORTRAIT')}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    currentOrientation === 'PORTRAIT'
                      ? 'bg-white text-[#0071e3] shadow-2xs font-semibold'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  A4 세로
                </button>
                <button
                  type="button"
                  onClick={() => handleOrientationChange('LANDSCAPE')}
                  className={`rounded-md px-2 py-1 font-medium transition ${
                    currentOrientation === 'LANDSCAPE'
                      ? 'bg-white text-[#0071e3] shadow-2xs font-semibold'
                      : 'text-[#6e6e73] hover:text-[#1d1d1f]'
                  }`}
                >
                  A4 가로
                </button>
              </div>

              <select
                value={currentMarginKey}
                onChange={(e) => handleMarginPresetChange(e.target.value)}
                className="rounded-lg border border-black/[0.1] bg-white px-2 py-1 text-[11px] font-medium text-[#1d1d1f] focus:border-[#0071e3] focus:outline-none"
                title="A4 용지 여백"
              >
                {MARGIN_PRESETS.map((preset) => (
                  <option key={preset.label} value={`${preset.px}:${preset.py}`}>
                    {preset.label}
                  </option>
                ))}
              </select>
            </div>

            <PreviewDialogBtn />

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3 py-1.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] transition"
            >
              <History className="h-3.5 w-3.5 text-[#6e6e73]" />
              버전 이력
            </button>

            <button
              type="button"
              disabled={saving || publishing}
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 rounded-xl border border-black/[0.1] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1d1d1f] hover:bg-black/[0.03] disabled:opacity-50 transition"
            >
              {savedFeedback ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  저장됨
                </>
              ) : (
                <>
                  <Save className="h-3.5 w-3.5 text-[#6e6e73]" />
                  {saving ? '저장 중...' : '저장'}
                </>
              )}
            </button>

            <button
              type="button"
              disabled={saving || publishing}
              onClick={handlePublish}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0062c4] disabled:opacity-50 transition"
            >
              <Send className="h-3.5 w-3.5" />
              {publishing ? '발행 중...' : '발행'}
            </button>
          </div>
        </header>

        {bannerError && (
          <div className="bg-red-50 border-b border-red-200 px-6 py-2 text-xs text-red-700">
            {bannerError}
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-hidden">
          <Designer />
        </div>
      </div>

      <DragOverlayWrapper />

      <RevisionHistoryModal
        formId={form.id}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onRestored={handleRestored}
      />
    </DndContext>
  );
}
