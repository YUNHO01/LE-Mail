'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Loader2 } from 'lucide-react';
import type { FormDto } from '@lemail/shared-types';
import { formsApi } from '@/lib/api';
import { DesignerContextProvider } from '@/components/form-builder/DesignerContext';
import { FormBuilder } from '@/components/form-builder/FormBuilder';

export default function ConsoleFormBuilderPage() {
  const params = useParams<{ id: string }>();
  const [form, setForm] = useState<FormDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!params?.id) return;
    let active = true;
    setLoading(true);
    formsApi
      .getForm(params.id)
      .then((res) => {
        if (active) setForm(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : '양식을 불러오지 못했습니다.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [params?.id]);

  if (loading) {
    return (
      <div className="h-[calc(100vh-3rem)] flex items-center justify-center text-sm text-[#6e6e73] gap-2">
        <Loader2 className="h-5 w-5 animate-spin text-[#0071e3]" />
        양식을 불러오는 중입니다...
      </div>
    );
  }

  if (error || !form) {
    return (
      <div className="h-[calc(100vh-3rem)] flex flex-col items-center justify-center gap-3 text-sm text-red-600">
        <p>{error || '양식을 찾을 수 없습니다.'}</p>
        <Link href="/forms" className="text-xs text-[#0071e3] hover:underline">
          양식 목록으로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <DesignerContextProvider>
      <FormBuilder initialForm={form} />
    </DesignerContextProvider>
  );
}
