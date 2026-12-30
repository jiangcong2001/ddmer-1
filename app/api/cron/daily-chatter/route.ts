import { NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";

export const dynamic = "force-dynamic";

// 每天早上8点(北京时间)自动发一条正能量说说，来源一言 hitokoto
export async function GET(request: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = request.headers.get("authorization");
      if (auth !== `Bearer ${secret}` && request.headers.get("x-cron-secret") !== secret) {
        return NextResponse.json({ error: "unauthorized" }, { status: 401 });
      }
    }

    // 北京时间今天的起止（转 UTC）
    const now = new Date();
    const cst = new Date(now.getTime() + 8 * 3600 * 1000);
    const startUtc = new Date(Date.UTC(cst.getUTCFullYear(), cst.getUTCMonth(), cst.getUTCDate()) - 8 * 3600 * 1000);
    const endUtc = new Date(startUtc.getTime() + 24 * 3600 * 1000);

    const existing = await prisma.chatter.findFirst({
      where: { mood: "每日一言", created_at: { gte: startUtc, lt: endUtc } },
    });
    if (existing) {
      return NextResponse.json({ ok: true, skipped: true, id: existing.id });
    }

    const res = await fetch("https://v1.hitokoto.cn/?c=d&c=i&c=k&c=e&encode=json", {
      cache: "no-store",
    });
    if (!res.ok) throw new Error("hitokoto fetch failed");
    const data = await res.json();
    const text = (data.hitokoto || "").trim();
    if (!text) throw new Error("empty hitokoto");
    const who = data.from_who ? `——${data.from_who}` : "";
    const from = data.from ? `《${data.from}》` : "";
    const content = `${text}${who}${from}`;

    const chatter = await prisma.chatter.create({
      data: { content, images: "[]", mood: "每日一言", status: "published" },
    });
    return NextResponse.json({ ok: true, id: chatter.id, content });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "failed" }, { status: 500 });
  }
}
