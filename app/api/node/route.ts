import { NextResponse } from "next/server";
import { pbkdf2Sync, createDecipheriv } from "crypto";

// 节点信息以页面密码派生密钥 AES-256-GCM 加密存储，明文不在代码/仓库里；
// 只有服务端用正确密码才能解密，错误密码返回 401 且不泄露任何节点信息。
const BLOB = {"salt":"8LQ49PZPNPy+2CAev/RUAA==","iv":"+QkJ4gNnefuBP5QE","tag":"DMBxTeHTqhiYcawqdTzGHw==","data":"T0tLOydc1ckcX8G9a4sj7tQH/4EmTGMrxANJT0UGGkr2zk8JilXjHYXZOg7xHOuc5oMnoIXLLmmoWAR7WQfzupD2hHq67jHOqPl57VyOZ86Iqy32BLegcdW5mDBV/GJ9pLJ7Jp32Ki6pjF7Q1AkKVgP5kdBOo5Lvn/wZKnmUxpFcl++XVWZmmPMgI3C7qvyA90Jlg9u93nOySUHS1vJ4N27WjKULD2rGMG9PiBxa1y3ZXVt+d5e4MNeGQLJ1SReQ3KiVWn/pFHi87Jtsw6LHCJJIUURMmYvDr58JBzU0Ac9gXcPZfIWN/feGUE84cO7ws2Hda70AO54l/fow0t9qyKCMKxaRi0JqWQqhdRBPign0byvt0U4QMUJIGhzhlPzYT5zvYjLtiwgfrfojEu6TQieXshgZBlWqn3MezxkGcqLebVh9J0PSMpihALO5STtXHnLrgnssY1LvOfsN2MO/C2ESNfUJb600dFBpoHfNpgoeIdhEHbEdTblNmsQxUH9ud2Z7zUf5BQbEli2NiLop6ze00a1VgbMxo62UDA=="};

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
