import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/app/lib/prisma";
import { getCurrentUser } from "@/app/lib/auth";
import { getFileRecord, uploadFile, getFileUrl } from "@/app/lib/r2";

const MAX_SIZE = 10 * 1024 * 1024; // 10MB

async function resolveKey(
  params: Promise<{ key: string[] }>
): Promise<string> {
  const { key } = await params;
  return key.map((segment) => decodeURIComponent(segment)).join("/");
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ key: string[] }> }
) {
  const key = await resolveKey(params);
  if (!key || key.includes("..") || key.includes("\\")) {
    return NextResponse.json({ error: "非法文件名" }, { status: 400 });
  }

  const record = await getFileRecord(key);
  if (!record) {
    return NextResponse.json({ error: "文件不存在" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(record.data), {
    headers: {
      "Content-Type": record.contentType,
      "Content-Length": String(record.data.length),
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ key: string[] }> }
) {
  try {
    const payload = await getCurrentUser(request);
    const userId = parseInt(payload.sub as string);
    if (isNaN(userId)) {
      return NextResponse.json({ error: "未登录" }, { status: 401 });
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.is_admin) {
      return NextResponse.json({ error: "需要管理员权限" }, { status: 403 });
    }

    const key = await resolveKey(params);
    if (!key || key.includes("..") || key.includes("\\")) {
      return NextResponse.json({ error: "非法文件名" }, { status: 400 });
    }

    const buffer = await request.arrayBuffer();
    if (!buffer.byteLength) {
      return NextResponse.json({ error: "缺少文件内容" }, { status: 400 });
    }
    if (buffer.byteLength > MAX_SIZE) {
      return NextResponse.json(
        { error: "文件大小超过 10MB 限制" },
        { status: 400 }
      );
    }

    const contentType =
      request.headers.get("content-type") || "application/octet-stream";
    await uploadFile(key, buffer, contentType);

    return NextResponse.json({ code: 0, url: getFileUrl(key), key });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "上传失败";
    if (message === "未登录" || message === "无效的令牌") {
      return NextResponse.json({ error: message }, { status: 401 });
    }
    console.error("Upload file error:", err);
    return NextResponse.json({ error: "上传失败" }, { status: 500 });
  }
}
