"use client";

import { useState } from "react";
import { Lock, Copy, Check, Loader2 } from "lucide-react";

type NodeInfo = { name: string; server: string; port: number; protocol: string; uuid: string; path: string; sni: string; link: string };

export default function NodePage() {
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [node, setNode] = useState<NodeInfo | null>(null);
  const [copied, setCopied] = useState("");

  async function unlock() {
    if (!password) return;
    setLoading(true);
    setError("");
    try {
      const r = await fetch("/api/node", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "密码不对");
      setNode(data.node);
    } catch (e: any) {
      setError(e.message || "密码不对");
    } finally {
      setLoading(false);
    }
  }

  async function copy(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(key);
    setTimeout(() => setCopied(""), 1500);
  }

  if (!node) {
    return (
      <div className="mx-auto max-w-md px-4 py-16">
        <div className="rounded-2xl border border-white/15 bg-white/5 p-6 backdrop-blur">
          <div className="mb-4 flex items-center gap-2 text-xl font-bold">
            <Lock className="h-5 w-5" /> 私密节点
          </div>
          <p className="mb-4 text-sm opacity-70">输入密码查看节点信息。</p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && unlock()}
            placeholder="密码"
            className="mb-3 w-full rounded-xl border border-white/20 bg-white/10 px-4 py-3 outline-none placeholder:text-current placeholder:opacity-50"
          />
          {error && <div className="mb-3 rounded-xl bg-red-500/15 px-4 py-3 text-sm text-red-500">{error}</div>}
          <button
            onClick={unlock}
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 font-bold text-white transition hover:bg-violet-500 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            打开
          </button>
        </div>
      </div>
    );
  }

  const rows: [string, string][] = [
    ["备注", node.name],
    ["地址", node.server],
    ["端口", String(node.port)],
    ["协议", node.protocol],
    ["UUID", node.uuid],
    ["路径", node.path],
    ["SNI/Host", node.sni],
  ];

  return (
    <div className="mx-auto max-w-md px-4 py-16">
      <div className="rounded-2xl border border-white/15 bg-white/5 p-6 backdrop-blur">
        <h1 className="mb-4 text-xl font-bold">{node.name}</h1>
        <div className="mb-5 space-y-2">
          {rows.map(([k, v]) => (
            <div key={k} className="flex items-center justify-between gap-3 rounded-xl bg-white/5 px-4 py-2.5 text-sm">
              <span className="shrink-0 opacity-60">{k}</span>
              <span className="break-all text-right font-mono">{v}</span>
            </div>
          ))}
        </div>
        <button
          onClick={() => copy(node.link, "link")}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 py-3 font-bold text-white transition hover:bg-violet-500"
        >
          {copied === "link" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied === "link" ? "已复制" : "一键复制 vless:// 链接"}
        </button>
        <p className="mt-4 break-all text-xs opacity-50">{node.link}</p>
      </div>
    </div>
  );
}
