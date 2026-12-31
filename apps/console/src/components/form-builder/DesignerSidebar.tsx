'use client';

import React from 'react';
import { useDesigner } from './DesignerContext';
import { FormElementsSidebar } from './FormElementsSidebar';
import { PropertiesFormSidebar } from './PropertiesFormSidebar';

export function DesignerSidebar() {
  const { selectedElement } = useDesigner();

  return (
    <aside className="w-[340px] max-w-[340px] flex flex-col flex-grow-0 shrink-0 border-l border-black/[0.08] bg-white h-full overflow-y-auto p-4">
      {!selectedElement ? <FormElementsSidebar /> : <PropertiesFormSidebar />}
    </aside>
  );
}
