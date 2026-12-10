import { useEffect, useState } from "react";

export interface ToastItem {
  id: number;
  title: string;
  description?: string;
}

let toasts: ToastItem[] = [];
const listeners = new Set<(items: ToastItem[]) => void>();
let nextId = 1;

function emit() {
  listeners.forEach((listener) => listener([...toasts]));
}

export function toast(title: string, description?: string) {
  const id = nextId++;
  toasts = [...toasts.slice(-2), { id, title, description }];
  emit();
  window.setTimeout(() => {
    toasts = toasts.filter((t) => t.id !== id);
    emit();
  }, 4000);
}

export function useToast() {
  const [items, setItems] = useState<ToastItem[]>(toasts);
  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);
  return { toasts: items, toast };
}
