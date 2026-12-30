'use client';

import React from 'react';
import { PageHeader } from '@/components/common';
import { Info, Link2 } from 'lucide-react';

export default function ConsoleLinksMigratedPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="링크 관리"
        subtitle="서비스 이동 링크 설정은 플랫폼 콘솔에서 통합 관리됩니다."
        icon={<Link2 className="h-5 w-5" />}
      />

      <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-6 text-sm text-sky-900 flex items-start gap-3">
        <Info className="h-5 w-5 text-[#0071e3] shrink-0 mt-0.5" />
        <div className="space-y-1.5 leading-relaxed">
          <p className="font-semibold">플랫폼 콘솔로 이관되었습니다</p>
          <p className="text-xs text-sky-800">
            웹메일, 업무 데스크, 드라이브 서비스 이동 링크 관리는 <strong>LE Mail 플랫폼 콘솔 &gt; 링크 관리</strong> 메뉴에서 통합 설정할 수 있습니다.
          </p>
        </div>
      </div>
    </div>
  );
}
