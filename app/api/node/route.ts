import { NextResponse } from "next/server";
import { pbkdf2Sync, createDecipheriv } from "crypto";

// 节点信息以页面密码派生密钥 AES-256-GCM 加密存储，明文不在代码/仓库里；
// 只有服务端用正确密码才能解密，错误密码返回 401 且不泄露任何节点信息。
const BLOB = {"salt":"zqg7t9H4+cgPIQywdlzQ+A==","iv":"kHcS3SPvZPFqivn6","tag":"AxgY0DXuSQZkBWQkxnLWbg==","data":"YS29n4vREOwHEifb+9Isw8LjYmzZDWi2MQphC+mUdIWVM/tfD4Fe3yBMfEUM3XY0zxGLWe9CF5bkbaufwE5hRyirZFQWfsQd0DrAMoB/gPSOzu7vwNQALVbgHU7bt+MyI/O65VjuaGsMQJlnlsj5EqM8lreEaTdmbYpYLKIuwwkHrihTbgIEsmmCtiYH6tqqHKfbi/aAyHo7LZW4SLs6HAKJczP18KmiVeNVm2e6nlnEgrvxjESIyucVTIvPKeluw4sIMJd7PyX7xgraPEQxB5wwIiomyb1RKS3ep+2B0229+mZnl9dbbvAwO13h2/m8mHaE9SLJNdqMtiasupumnXYH1EnFAVx76ZHdhkRdx7d9tokjDSp3Pna+E8lQ9IBBv2emsJyqVU//MbwhSOuvaNYwlg=="};

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const password = (body?.password || "").toString();
    if (!password) return NextResponse.json({ error: "请输入密码" }, { status: 400 });
    const key = pbkdf2Sync(password, Buffer.from(BLOB.salt, "base64"), 600000, 32, "sha256");
    try {
      const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(BLOB.iv, "base64"));
      decipher.setAuthTag(Buffer.from(BLOB.tag, "base64"));
      const plain = Buffer.concat([
        decipher.update(Buffer.from(BLOB.data, "base64")),
        decipher.final(),
      ]).toString("utf8");
      return NextResponse.json({ ok: true, node: JSON.parse(plain) });
    } catch {
      await new Promise((r) => setTimeout(r, 800));
      return NextResponse.json({ error: "密码不对" }, { status: 401 });
    }
  } catch {
    return NextResponse.json({ error: "出错了，稍后再试" }, { status: 500 });
  }
}
