"use client";

import { useEffect, useState } from "react";
import { onToast, ToastKind } from "../lib/toast";

type Item = { id: number; text: string; kind: ToastKind; plans?: boolean; signIn?: boolean };

let nextId = 1;

// Mounted once in the root layout. Any write-through helper can call
// showToast() from lib/toast.ts and it will surface here, on every page.
export default function ToastHost() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    // 402 means "this is part of a plan": whatever screen it happens on, show the way there.
    const real = window.fetch;
    window.fetch = async (...a) => {
      const r = await real(...a);
      // Signed out elsewhere, or after 30 days: said in words, with what is on the screen left alone.
      if (r.status === 401 && /^\/api\//.test(new URL(String((a[0] as Request)?.url ?? a[0]), location.href).pathname) && !/bootstrap|\/auth\//.test(String((a[0] as Request)?.url ?? a[0]))) {
        const id = nextId++;
        setItems(prev => [...prev.filter(i => !i.signIn), { id, text: "You are signed out.", kind: "error", signIn: true }]);
        return new Response(JSON.stringify({ error: "You are signed out. Sign in in another tab, then try again here: what you wrote stays." }), { status: 401, headers: { "Content-Type": "application/json" } });
      }
      if (r.status === 402) void r.clone().json().then(d => {
        const id = nextId++, text = String(d?.error ?? "This is part of a paid plan.").replace(/ See Plans, under You[^.]*\./, "");
        setItems(prev => [...prev.filter(i => !i.plans), { id, text, kind: "ok", plans: true }]);
        setTimeout(() => setItems(prev => prev.filter(i => i.id !== id)), 12_000);
      }).catch(() => {});
      return r;
    };
    const off = onToast(({ text, kind }) => {
      const id = nextId++;
      setItems(prev => [...prev, { id, text, kind }]);
      setTimeout(() => setItems(prev => prev.filter(i => i.id !== id)), 5000);
    });
    return () => { window.fetch = real; off?.(); };
  }, []);

  if (items.length === 0) return null;

  return (
    <div className="toasts" role="status">
      {items.map(item => <div key={item.id} className={`toast${item.kind === "error" ? " bad" : ""}`}>{item.text}{item.signIn && <> <a href="/login/" target="_blank"><b>Sign in</b></a></>}{item.plans && <> <a href="/plans/"><b>See the plans</b></a></>}</div>)}
    </div>
  );
}
