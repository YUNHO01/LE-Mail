'use client';

import React, { createContext, useContext, useState, type Dispatch, type SetStateAction } from 'react';
import type { FormElementInstance, FormLayoutConfig } from '@lemail/shared-types';

const DEFAULT_LAYOUT_CONFIG: FormLayoutConfig = {
  paperSize: 'A4',
  orientation: 'PORTRAIT',
  pageCount: 1,
  paperMaxWidth: 794,
  paddingX: 48,
  paddingY: 40,
  showBorder: true,
};

function removeElementInTree(list: FormElementInstance[], id: string): FormElementInstance[] {
  return list
    .filter((el) => el.id !== id)
    .map((el) =>
      el.children && el.children.length > 0
        ? { ...el, children: removeElementInTree(el.children, id) }
        : el,
    );
}

function updateElementInTree(
  list: FormElementInstance[],
  id: string,
  updated: FormElementInstance,
): FormElementInstance[] {
  return list.map((el) => {
    if (el.id === id) return updated;
    if (el.children && el.children.length > 0) {
      return { ...el, children: updateElementInTree(el.children, id, updated) };
    }
    return el;
  });
}

interface DesignerContextType {
  elements: FormElementInstance[];
  setElements: Dispatch<SetStateAction<FormElementInstance[]>>;
  layoutConfig: FormLayoutConfig;
  setLayoutConfig: Dispatch<SetStateAction<FormLayoutConfig>>;
  addPage: () => void;
  removePage: (pageIndex: number) => void;
  addElement: (index: number, element: FormElementInstance) => void;
  removeElement: (id: string) => void;
  selectedElement: FormElementInstance | null;
  setSelectedElement: Dispatch<SetStateAction<FormElementInstance | null>>;
  updateElement: (id: string, element: FormElementInstance) => void;
}

const DesignerContext = createContext<DesignerContextType | null>(null);

export function DesignerContextProvider({ children }: { children: React.ReactNode }) {
  const [elements, setElements] = useState<FormElementInstance[]>([]);
  const [layoutConfig, setLayoutConfig] = useState<FormLayoutConfig>(DEFAULT_LAYOUT_CONFIG);
  const [selectedElement, setSelectedElement] = useState<FormElementInstance | null>(null);

  const addPage = () => {
    setLayoutConfig((prev) => ({
      ...prev,
      pageCount: Math.max(1, prev.pageCount ?? 1) + 1,
    }));
  };

  const removePage = (pageIndex: number) => {
    setLayoutConfig((prev) => {
      const current = Math.max(1, prev.pageCount ?? 1);
      if (current <= 1) return prev;
      return {
        ...prev,
        pageCount: current - 1,
      };
    });
    setElements((prev) =>
      prev
        .filter((el) => (el.extraAttributes?.pageIndex ?? 0) !== pageIndex)
        .map((el) => {
          const pIdx =
            typeof el.extraAttributes?.pageIndex === 'number' ? el.extraAttributes.pageIndex : 0;
          if (pIdx > pageIndex) {
            return {
              ...el,
              extraAttributes: {
                ...(el.extraAttributes ?? {}),
                pageIndex: pIdx - 1,
              },
            };
          }
          return el;
        }),
    );
    setSelectedElement((prev) => {
      if (!prev) return null;
      const pIdx =
        typeof prev.extraAttributes?.pageIndex === 'number' ? prev.extraAttributes.pageIndex : 0;
      return pIdx === pageIndex ? null : prev;
    });
  };

  const addElement = (index: number, element: FormElementInstance) => {
    setElements((prev) => {
      const next = [...prev];
      next.splice(index, 0, element);
      return next;
    });
  };

  const removeElement = (id: string) => {
    setElements((prev) => removeElementInTree(prev, id));
    setSelectedElement((prev) => (prev?.id === id ? null : prev));
  };

  const updateElement = (id: string, element: FormElementInstance) => {
    setElements((prev) => updateElementInTree(prev, id, element));
    setSelectedElement((prev) => (prev?.id === id ? element : prev));
  };

  return (
    <DesignerContext.Provider
      value={{
        elements,
        setElements,
        layoutConfig,
        setLayoutConfig,
        addPage,
        removePage,
        addElement,
        removeElement,
        selectedElement,
        setSelectedElement,
        updateElement,
      }}
    >
      {children}
    </DesignerContext.Provider>
  );
}

export function useDesigner(): DesignerContextType {
  const ctx = useContext(DesignerContext);
  if (!ctx) {
    throw new Error('useDesigner must be used within a DesignerContextProvider');
  }
  return ctx;
}
