"use client";

import { useState } from "react";
import { Camera, Music2, BookHeart, Link2, Download, Loader2, Copy, Check } from "lucide-react";

type Media = { type: "video" | "image"; url: string; thumb?: string; width?: number; height?: number };
type Result = { platform: string; title: string; content: string; author?: string; media: Media[] };

const cards = [
  {
    name: "Instagram 解析",
    desc: "解析 Instagram 帖子与 Reels，返回无水印图片、视频直链。",
    icon: Camera,
    gradient: "linear-gradient(135deg,#833ab4,#fd1d1d,#fcb045)",
    placeholder: "粘贴 Instagram 链接，如 https://www.instagram.com/p/xxxx/",
  },
  {
    name: "抖音解析",
    desc: "解析抖音视频和图集，返回封面、作者、文案与无水印媒体资源。",
    icon: Music2,
    gradient: "linear-gradient(135deg,#3a3a5e,#7b6fd6)",
    placeholder: "粘贴抖音分享链接或文案，如 https://v.douyin.com/xxxx/",
  },
  {
    name: "小红书解析",
    desc: "解析小红书笔记，返回封面与视频资源（风控较严，可能失败）。",
    icon: BookHeart,
    gradient: "linear-gradient(135deg,#ff2442,#ff7a59)",
    placeholder: "粘贴小红书分享链接，如 https://www.xiaohongshu.com/explore/xxxx",
  },
];

export default function ParseToolPage() {
  const [active, setActive] = useState(0);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [copied, setCopied] = useState("");

  async function parse() {
    if (!input.trim()) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const r = await fetch("/api/parse", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: input.trim() }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || "解析失败");
      setResult(data);
    } catch (e: any) {
      setError(e.message || "解析失败，请稍后再试");
    } finally {
      setLoading(false);
    }
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied(""), 1500);
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <h1 className="mb-2 text-3xl font-bold">解析工具</h1>
      <p className="mb-8 text-sm opacity-70">粘贴链接，获取无水印媒体直链。仅供个人学习与备份，请尊重原作者版权。</p>

      <div className="mb-8 grid gap-4 sm:grid-cols-3">
        {cards.map((c, i) => (
          <button
            key={c.name}
            onClick={() => setActive(i)}
            className={`rounded-2xl p-5 text-left text-white shadow-lg transition hover:-translate-y-0.5 ${
              active === i ? "ring-4 ring-white/60" : "opacity-85"
            }`}
            style={{ background: c.gradient }}
          >
            <c.icon className="mb-3 h-8 w-8" />
            <div className="mb-1 text-lg font-bold">{c.name}</div>
            <div className="text-sm text-white/85">{c.desc}</div>
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Link2 className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && parse()}
            placeholder={cards[active].placeholder}
            className="w-full rounded-xl border border-white/20 bg-white/10 py-3 pl-10 pr-3 outline-none backdrop-blur placeholder:text-current placeholder:opacity-50"
          />
        </div>
        <button
          onClick={parse}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl bg-violet-600 px-6 py-3 font-bold text-white transition hover:bg-violet-500 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          解析
        </button>
      </div>

      {error && <div className="mt-6 rounded-xl bg-red-500/15 px-4 py-3 text-red-500">{error}</div>}

      {result && (
        <div className="mt-8 rounded-2xl border border-white/15 bg-white/5 p-5 backdrop-blur">
          <div className="mb-1 text-sm opacity-70">
            {result.platform}
            {result.author ? ` · @${result.author}` : ""}
          </div>
          {result.title && <div className="mb-1 font-bold">{result.title}</div>}
          {result.content && <p className="mb-4 whitespace-pre-wrap text-sm opacity-85">{result.content}</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            {result.media.map((m, i) => (
              <div key={i} className="overflow-hidden rounded-xl bg-black/20">
                {m.type === "video" ? (
                  <video src={m.url} poster={m.thumb} controls className="max-h-96 w-full object-contain" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={m.url} alt="" className="max-h-96 w-full object-contain" />
                )}
                <div className="flex gap-2 p-3">
                  <a
                    href={m.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-violet-600 py-2 text-sm font-bold text-white hover:bg-violet-500"
                  >
                    <Download className="h-4 w-4" /> 下载{m.type === "video" ? "视频" : "图片"}
                  </a>
                  <button
                    onClick={() => copy(m.url)}
                    className="flex items-center gap-1 rounded-lg bg-white/10 px-3 py-2 text-sm hover:bg-white/20"
                  >
                    {copied === m.url ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    复制直链
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
