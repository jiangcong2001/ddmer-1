import { prisma } from "@/app/lib/prisma";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";

/**
 * 文件存储（Backblaze B2 私有桶版 + 数据库兜底）
 *
 * 新上传文件存入 Backblaze B2 私有 bucket（首 10GB 免费），
 * 通过本站 /api/files/<key> 路由由服务器用密钥读取后转发，
 * 访客看到的仍是博客域名链接。B2 环境变量未配置或 B2
 * 不可用时，自动退回 Neon 数据库 uploaded_file 表存储；
 * 历史已存数据库的文件继续可读。接口与原 R2 版一致。
 */

const B2_KEY_ID = process.env.B2_KEY_ID;
const B2_APPLICATION_KEY = process.env.B2_APPLICATION_KEY;
const B2_BUCKET = process.env.B2_BUCKET;
const B2_ENDPOINT = process.env.B2_ENDPOINT;

const b2Enabled = Boolean(
  B2_KEY_ID && B2_APPLICATION_KEY && B2_BUCKET && B2_ENDPOINT
);

let s3: S3Client | null = null;
function getS3(): S3Client {
  if (!s3) {
    // endpoint 形如 https://s3.us-east-005.backblazeb2.com，region 取 us-east-005
    const host = new URL(B2_ENDPOINT as string).hostname;
    const region = host.split(".")[1] || "us-east-005";
    s3 = new S3Client({
      region,
      endpoint: B2_ENDPOINT,
      credentials: {
        accessKeyId: B2_KEY_ID as string,
        secretAccessKey: B2_APPLICATION_KEY as string,
      },
    });
  }
  return s3;
}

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

async function uploadToDb(
  key: string,
  buffer: ArrayBuffer,
  contentType: string
): Promise<void> {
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
}

export async function uploadFile(
  key: string,
  buffer: ArrayBuffer,
  contentType: string
): Promise<string> {
  if (b2Enabled) {
    try {
      await getS3().send(
        new PutObjectCommand({
          Bucket: B2_BUCKET,
          Key: key,
          Body: Buffer.from(buffer),
          ContentType: contentType,
        })
      );
      return getFileUrl(key);
    } catch (err) {
      console.error('[B2 upload failed]', err);
      // B2 不可用时退回数据库，保证上传不中断
    }
  }
  await uploadToDb(key, buffer, contentType);
  return getFileUrl(key);
}

export async function deleteFile(key: string): Promise<void> {
  if (b2Enabled) {
    try {
      await getS3().send(
        new DeleteObjectCommand({ Bucket: B2_BUCKET, Key: key })
      );
    } catch {
      // ignore
    }
  }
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
  if (b2Enabled) {
    try {
      const res = await getS3().send(
        new GetObjectCommand({ Bucket: B2_BUCKET, Key: key })
      );
      if (res.Body) {
        const bytes = await res.Body.transformToByteArray();
        return {
          contentType: res.ContentType || "application/octet-stream",
          data: Buffer.from(bytes),
        };
      }
    } catch {
      // B2 里没有就查数据库（历史文件）
    }
  }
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
    if (parsed.hostname.endsWith(".backblazeb2.com")) return true;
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
  // 私有桶不做浏览器直传，统一 PUT 到本站 /api/files/<key>，服务器再存 B2
  return getFileUrl(key);
}
