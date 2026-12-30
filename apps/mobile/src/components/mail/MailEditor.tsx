'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';
import { ChevronDown, ChevronUp, Loader2 } from 'lucide-react';

export interface MailEditorProps {
  value: string;
  onChange: (html: string, text: string) => void;
  placeholder?: string;
  minHeight?: string;
  defaultToolbarCollapsed?: boolean;
}

// Next.js SSR 방지: 클라이언트 사이드에서만 Quill 로드
const DynamicQuillEditor = dynamic(() => import('./QuillEditor'), {
  ssr: false,
  loading: () => (
    <div className="flex h-80 items-center justify-center bg-slate-50/50 text-slate-400">
      <div className="flex items-center gap-2 text-xs font-medium">
        <Loader2 className="h-4 w-4 animate-spin text-sky-600" />
        <span>편집기 로딩 중...</span>
      </div>
    </div>
  ),
});

export const MailEditor: React.FC<MailEditorProps> = ({
  value,
  onChange,
  placeholder = '메일 내용을 입력하세요...',
  minHeight = '350px',
  defaultToolbarCollapsed = true,
}) => {
  const [toolbarCollapsed, setToolbarCollapsed] = useState(defaultToolbarCollapsed);

  return (
    <div className="relative flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden transition-all focus-within:border-sky-500 focus-within:ring-2 focus-within:ring-sky-100">
      <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/80 px-3 py-1.5">
        <span className="text-[11px] font-semibold text-slate-500">본문</span>
        <button
          type="button"
          onClick={() => setToolbarCollapsed((prev) => !prev)}
          aria-expanded={!toolbarCollapsed}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-slate-600 active:bg-slate-200/70 transition-colors"
        >
          <span>{toolbarCollapsed ? '서식 도구 펼치기' : '서식 도구 접기'}</span>
          {toolbarCollapsed ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
      <DynamicQuillEditor
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        minHeight={minHeight}
        toolbarCollapsed={toolbarCollapsed}
      />
    </div>
  );
};

export default MailEditor;
