import { prisma } from "@/app/lib/prisma";

/**
 * 文件存储（数据库版）
 *
 * 原项目使用 Cloudflare R2 对象存储。R2 激活需要绑定银行卡，
 * 因此这里改为把上传文件直接存入 Neon PostgreSQL 的 uploaded_file 表，
 * 通过 /api/files/<key> 路由对外提供访问。接口与原 R2 版保持一致，
 * 上层代码无需改动。免费额度内足够个人博客使用。
 */

let tableReady: Promise<void> | null = null;

async function ensureTable(): Promise<void> {
  if (!tableReady) {
    tableReady = prisma
      .$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS uploaded_file (
          key TEXT PRIMARY KEY,
          content_type TEXT NOT NULL,
          data BYTEA NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`
      )
      .then(() => undefined)
      .catch((err) => {
        tableReady = null;
        throw err;
      });
  }
  return tableReady;
}

export async function uploadFile(
  key: string,
  buffer: ArrayBuffer,
  contentType: string
): Promise<string> {
  await ensureTable();
  const data = Buffer.from(buffer);
  await prisma.$executeRaw`
    INSERT INTO uploaded_file (key, content_type, data)
    VALUES (${key}, ${contentType}, ${data})
    ON CONFLICT (key) DO UPDATE
      SET content_type = EXCLUDED.content_type,
          data = EXCLUDED.data,
          created_at = now()
  `;
  return getFileUrl(key);
}

export async function deleteFile(key: string): Promise<void> {
  try {
    await ensureTable();
    await prisma.$executeRaw`DELETE FROM uploaded_file WHERE key = ${key}`;
  } catch {
    // ignore
  }
}

export async function getFile(key: string): Promise<Buffer | null> {
  const record = await getFileRecord(key);
  return record ? record.data : null;
}

export async function getFileRecord(
  key: string
): Promise<{ contentType: string; data: Buffer } | null> {
  try {
    await ensureTable();
    const rows = await prisma.$queryRaw<
      Array<{ content_type: string; data: Buffer | Uint8Array }>
    >`SELECT content_type, data FROM uploaded_file WHERE key = ${key} LIMIT 1`;
    if (!rows.length) return null;
    return {
      contentType: rows[0].content_type,
      data: Buffer.from(rows[0].data),
    };
  } catch {
    return null;
  }
}

export function getFileUrl(key: string): string {
  return `/api/files/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function cleanUrlPath(url: string): string {
  try {
    const parsed = new URL(url, "http://localhost");
    let path = parsed.pathname;
    if (path.startsWith("/api/files/")) {
      path = path.slice("/api/files/".length);
    }
    return decodeURIComponent(path.replace(/^\//, ""));
  } catch {
    return url.replace(/^\//, "");
  }
}

export function isR2Url(url: string): boolean {
  try {
    const parsed = new URL(url, "http://localhost");
    if (parsed.pathname.startsWith("/api/files/")) return true;
    if (parsed.hostname.endsWith(".r2.cloudflarestorage.com")) return true;
    return false;
  } catch {
    return false;
  }
}

export function extractR2Urls(content: string): string[] {
  const urls: string[] = [];
  const mdImg = /!\[.*?\]\(((?:https?:\/\/|\/)[^\s)]+)\)/g;
  const htmlImg = /<img[^>]+src=["']((?:https?:\/\/|\/)[^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = mdImg.exec(content)) !== null) urls.push(m[1]);
  while ((m = htmlImg.exec(content)) !== null) urls.push(m[1]);
  return [...new Set(urls.filter(isR2Url))];
}

export function generateFileName(ext: string): string {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8);
  return `${timestamp}-${random}.${ext}`;
}

export async function getPresignedUploadUrl(
  key: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  contentType: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  expiresIn: number = 300
): Promise<string> {
  // 数据库版存储没有预签名直传，改为 PUT 到本站 /api/files/<key>
  return getFileUrl(key);
}
