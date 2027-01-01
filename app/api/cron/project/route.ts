import { NextResponse } from "next/server";
import { createHash, timingSafeEqual } from "crypto";
import { prisma } from "@/app/lib/prisma";

// 与 /api/cron/post 相同的密钥校验（内嵌 SHA256 哈希，明文不在代码里）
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

// 带密钥往项目板块加项目：POST /api/cron/project，header x-cron-secret
// 按 slug 幂等 upsert，重复调用只更新不重复建。
export async function POST(request: Request) {
  try {
    if (!authorized(request)) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    const body = await request.json();
    const { name, slug, description, long_description, cover_image, tech_stack, link_github, link_live, link_docs, status, status_label, is_featured, sort } = body || {};
    if (!name || !slug) {
      return NextResponse.json({ error: "缺少 name/slug" }, { status: 400 });
    }
    const data = {
      name: name.toString().trim(),
      description: (description || "").toString(),
      long_description: (long_description || "").toString(),
      cover_image: (cover_image || "").toString(),
      tech_stack: JSON.stringify(Array.isArray(tech_stack) ? tech_stack.map((t: unknown) => t.toString()) : []),
      link_github: (link_github || "").toString(),
      link_live: (link_live || "").toString(),
      link_docs: (link_docs || "").toString(),
      status: (status || "active").toString(),
      status_label: (status_label || "").toString(),
      is_featured: Boolean(is_featured),
      sort: Number.isFinite(Number(sort)) ? Number(sort) : 0,
    };
    const project = await prisma.project.upsert({
      where: { slug: slug.toString().trim() },
      update: data,
      create: { slug: slug.toString().trim(), ...data },
    });
    return NextResponse.json({ ok: true, id: project.id, slug: project.slug });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || "failed" }, { status: 500 });
  }
}
