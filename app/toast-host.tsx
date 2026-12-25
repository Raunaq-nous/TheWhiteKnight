"use client";

import { useEffect, useState } from "react";
import { onToast, ToastKind } from "../lib/toast";

type Item = { id: number; text: string; kind: ToastKind };

let nextId = 1;

// Mounted once in the root layout. Any write-through helper can call
// showToast() from lib/toast.ts and it will surface here, on every page.
export default function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    return onToast(({ text, kind }) => {
      const id = nextId++;
      setItems(prev => [...prev, { id, text, kind }]);
      setTimeout(() => setItems(prev => prev.filter(i => i.id !== id)), 5000);
    });
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="toasts" role="status">
      {items.map(item => <div key={item.id} className={`toast${item.kind === "error" ? " bad" : ""}`}>{item.text}</div>)}
    </div>
  );
}
