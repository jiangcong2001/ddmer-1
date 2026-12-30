import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { prisma } from "@/app/lib/prisma";

// 内嵌密钥的 SHA256 哈希（明文不在代码里）；env CRON_SECRET 存在时优先用 env
const EMBEDDED_SECRET_HASH = "01d4bbc9b45556675dc5d63cb96bc77b7ba9c7c0ea918b609ac70674323448d1";

function authorized(request: Request) {
  const provided = request.headers.get("x-cron-secret") || "";
  if (!provided) return false;
  const envSecret = process.env.CRON_SECRET;
  if (envSecret) return provided === envSecret;
  const digest = createHash("sha256").update(provided).digest();
  const expected = Buffer.from(EMBEDDED_SECRET_HASH, "hex");
  return digest.length === expected.length && timingSafeEqual(digest, expected);
}

export const dynamic = "force-dynamic";

// 带密钥发文章接口：POST /api/cron/post，header x-cron-secret
export async function POST(request: Request) {
  try {
    if (!authorized(request)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const { title, content, description, cover, slug, tags } = body || {};
    if (!title || !content) {
      return NextResponse.json({ error: "缺少 title/content" }, { status: 400 });
    }
    const finalSlug = (slug || `post-${Date.now()}`).toString().trim();
    const existing = await prisma.post.findUnique({ where: { slug: finalSlug } });
    if (existing) {
      return NextResponse.json({ ok: true, skipped: true, id: existing.id, slug: finalSlug });
    }
    const post = await prisma.post.create({
      data: {
        title: title.toString().trim(),
        slug: finalSlug,
        description: (description || "").toString(),
        content: content.toString(),
        cover: (cover || "").toString(),
        status: "published",
        word_count: content.toString().length,
        reading_time: Math.max(1, Math.ceil(content.toString().length / 400)),
        published_at: new Date(),
      },
    });
    if (Array.isArray(tags)) {
      for (const name of tags) {
        const tagName = name.toString().trim();
        if (!tagName) continue;
        const tag = await prisma.tag.upsert({
          where: { slug: tagName },
          update: {},
          create: { name: tagName, slug: tagName },
        }).catch(() => null);
        if (tag) {
          await prisma.postTag.create({ data: { post_id: post.id, tag_id: tag.id } }).catch(() => null);
        }
      }
    }
    return NextResponse.json({ ok: true, id: post.id, slug: post.slug });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "failed" }, { status: 500 });
  }
}
