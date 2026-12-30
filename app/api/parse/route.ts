import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 30;

type Media = { type: "video" | "image"; url: string; thumb?: string; width?: number; height?: number };
type Result = { platform: string; title: string; content: string; author?: string; media: Media[] };

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1";

function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s"'<>]+/);
  return m ? m[0].replace(/[，。！？、）】]+$/, "") : null;
}

/* ---------------- Instagram (logged-out GraphQL, same approach as ParseHub) ---------------- */

function shortcodeToMediaId(shortcode: string): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let id = 0n;
  for (const c of shortcode) {
    const v = alphabet.indexOf(c);
    if (v < 0) throw new Error("链接 ID 无效");
    id = id * 64n + BigInt(v);
  }
  return id.toString();
}

function igMedia(item: any): Media {
  const img = item?.image_versions2?.candidates?.[0];
  const vid = item?.video_versions?.[0];
  if (vid?.url) {
    return { type: "video", url: vid.url, thumb: img?.url, width: vid.width, height: vid.height };
  }
  return { type: "image", url: img?.url || "", width: img?.width, height: img?.height };
}


async function parseInstagramEmbed(shortcode: string): Promise<Result | null> {
  for (const kind of ["p", "reel"]) {
    const r = await fetch(`https://www.instagram.com/${kind}/${shortcode}/embed/captioned/`, {
      headers: { accept: "text/html", "user-agent": MOBILE_UA },
      redirect: "manual",
    });
    if (!r.ok) continue;
    const html = await r.text();
    const m = html.match(/"init",\[\],\[(.*?)\]\],/s);
    if (!m) continue;
    try {
      const payload = JSON.parse(`[${m[1]}]`);
      let context = payload[0]?.contextJSON;
      if (typeof context === "string") context = JSON.parse(context);
      const node = context?.gql_data?.shortcode_media;
      if (!node) continue;
      const nodes = node.edge_sidecar_to_children?.edges?.map((e: any) => e.node) || [node];
      const media: Media[] = nodes
        .map((n: any) =>
          n.video_url
            ? { type: "video" as const, url: n.video_url, thumb: n.display_url, width: n.dimensions?.width, height: n.dimensions?.height }
            : { type: "image" as const, url: n.display_url || n.display_src || "", width: n.dimensions?.width, height: n.dimensions?.height }
        )
        .filter((x: Media) => x.url);
      if (!media.length) continue;
      return {
        platform: "Instagram",
        title: "",
        content: node.edge_media_to_caption?.edges?.[0]?.node?.text || "",
        author: node.owner?.username || "",
        media,
      };
    } catch {
      continue;
    }
  }
  return null;
}

async function parseInstagram(url: string): Promise<Result> {
  const m = url.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|reels)\/([A-Za-z0-9_-]+)/);
  if (!m) throw new Error("无法提取 Instagram 帖子 ID，请粘贴帖子/Reels 链接");
  const shortcode = m[1];
  const mediaId = shortcodeToMediaId(shortcode);

  const home = await fetch("https://www.instagram.com/", { headers: { "user-agent": UA } });
  const homeText = await home.text();
  const lsd = homeText.match(/\["LSD",\[\],\{"token":"([^"]+)"/)?.[1];
  if (!lsd) throw new Error("Instagram 接口暂时不可用，请稍后再试");
  const setCookies =
    typeof (home.headers as any).getSetCookie === "function" ? (home.headers as any).getSetCookie() : [];
  const cookie = setCookies.map((c: string) => c.split(";")[0]).join("; ");
  const csrf = cookie.match(/csrftoken=([^;]+)/)?.[1] || "";

  const body = new URLSearchParams({
    lsd,
    fb_api_caller_class: "RelayModern",
    fb_api_req_friendly_name: "PolarisLoggedOutDesktopWWWPostRootContentQuery",
    server_timestamps: "true",
    variables: JSON.stringify({ media_id: mediaId }),
    doc_id: "27130156389949648",
  });
  const r = await fetch("https://www.instagram.com/api/graphql", {
    method: "POST",
    headers: {
      "user-agent": UA,
      "x-ig-app-id": "936619743392459",
      "x-asbd-id": "359341",
      "x-ig-www-claim": "0",
      origin: "https://www.instagram.com",
      "x-fb-friendly-name": "PolarisLoggedOutDesktopWWWPostRootContentQuery",
      "x-csrftoken": csrf,
      "x-fb-lsd": lsd,
      "x-requested-with": "XMLHttpRequest",
      referer: `https://www.instagram.com/p/${shortcode}/`,
      "content-type": "application/x-www-form-urlencoded",
      cookie,
    },
    body,
  });
  if (!r.ok) throw new Error(`Instagram 接口返回 ${r.status}，帖子可能私密或已删除`);
  const payloadText = await r.text();
  let payload: any;
  try { payload = JSON.parse(payloadText); } catch { const fb = await parseInstagramEmbed(shortcode); if (fb) return fb; throw new Error("Instagram 接口暂时不可用，请稍后再试"); }
  const item = payload?.data?.xig_polaris_media?.if_not_gated_logged_out;
  if (!item) { const fb = await parseInstagramEmbed(shortcode); if (fb) return fb; throw new Error("未获取到帖子内容，帖子可能私密、已删除或需要登录"); }

  const items = Array.isArray(item.carousel_media) && item.carousel_media.length ? item.carousel_media : [item];
  const media = items.map(igMedia).filter((x: Media) => x.url);
  if (!media.length) throw new Error("未获取到媒体直链");
  return {
    platform: "Instagram",
    title: item.title || "",
    content: item.caption?.text || "",
    author: item.user?.username || "",
    media,
  };
}

/* ---------------- Douyin (share page _ROUTER_DATA) ---------------- */

function findAweme(obj: any, depth = 0): any {
  if (!obj || typeof obj !== "object" || depth > 8) return null;
  if (obj.aweme_detail && typeof obj.aweme_detail === "object") return obj.aweme_detail;
  if (obj.video?.play_addr?.url_list || obj.images || obj.image_post_info) return obj;
  for (const v of Object.values(obj)) {
    const found = findAweme(v, depth + 1);
    if (found) return found;
  }
  return null;
}

async function parseDouyin(url: string): Promise<Result> {
  const r = await fetch(url, { headers: { "user-agent": MOBILE_UA }, redirect: "follow" });
  const html = await r.text();
  const m = html.match(/window\._ROUTER_DATA\s*=\s*(\{.*?\})<\/script>/s) || html.match(/_ROUTER_DATA\s*=\s*(\{.*?\});?\s*<\/script>/s);
  let aweme: any = null;
  if (m) {
    try {
      aweme = findAweme(JSON.parse(m[1]));
    } catch {
      /* fallthrough */
    }
  }
  if (!aweme) {
    // fallback: regex playwm url in page
    const vm = html.match(/https?:\\?\/\\?\/[^"']*playwm[^"']*/);
    if (vm) {
      const videoUrl = vm[0].replace(/\\\//g, "/").replace("playwm", "play");
      return { platform: "抖音", title: "", content: "", media: [{ type: "video", url: videoUrl }] };
    }
    throw new Error("未获取到抖音作品数据，链接可能失效");
  }
  const media: Media[] = [];
  const images = aweme.images || aweme.image_post_info?.images;
  if (Array.isArray(images) && images.length) {
    for (const img of images) {
      const list = img.url_list || img.display_image?.url_list || [];
      if (list.length) media.push({ type: "image", url: list[list.length - 1], width: img.width, height: img.height });
      const v = img.video?.play_addr?.url_list?.[0];
      if (v) media.push({ type: "video", url: v.replace("playwm", "play") });
    }
  } else if (aweme.video) {
    const v = aweme.video;
    let urls: string[] = v.play_addr?.url_list || [];
    if (Array.isArray(v.bit_rate) && v.bit_rate.length) {
      const best = [...v.bit_rate].sort(
        (a, b) =>
          (b.play_addr?.width || 0) * (b.play_addr?.height || 0) - (a.play_addr?.width || 0) * (a.play_addr?.height || 0)
      )[0];
      if (best?.play_addr?.url_list?.length) urls = best.play_addr.url_list;
    }
    if (urls.length) {
      media.push({
        type: "video",
        url: urls[0].replace("playwm", "play"),
        thumb: v.cover?.url_list?.slice(-1)[0],
        width: v.play_addr?.width,
        height: v.play_addr?.height,
      });
    }
  }
  if (!media.length) throw new Error("未获取到媒体直链");
  return {
    platform: "抖音",
    title: "",
    content: aweme.desc || "",
    author: aweme.author?.nickname || "",
    media,
  };
}

/* ---------------- Xiaohongshu (og meta fallback) ---------------- */

async function parseXhs(url: string): Promise<Result> {
  const r = await fetch(url, { headers: { "user-agent": MOBILE_UA }, redirect: "follow" });
  const html = await r.text();
  const media: Media[] = [];
  const ogVideo = html.match(/property="og:video(?::url)?"\s+content="([^"]+)"/)?.[1];
  const ogImage = html.match(/property="og:image"\s+content="([^"]+)"/)?.[1];
  const title = html.match(/property="og:title"\s+content="([^"]+)"/)?.[1] || "";
  const desc = html.match(/property="og:description"\s+content="([^"]+)"/)?.[1] || "";
  if (ogVideo) media.push({ type: "video", url: ogVideo.replace(/&amp;/g, "&"), thumb: ogImage });
  else if (ogImage) media.push({ type: "image", url: ogImage.replace(/&amp;/g, "&") });
  if (!media.length) throw new Error("未获取到小红书媒体，小红书风控较严，建议用 App 分享链接重试");
  return { platform: "小红书", title, content: desc, media };
}

export async function POST(req: NextRequest) {
  try {
    const { url: raw } = await req.json();
    const url = extractUrl(String(raw || ""));
    if (!url) return NextResponse.json({ error: "请粘贴有效的链接" }, { status: 400 });
    const host = new URL(url).hostname;
    let result: Result;
    if (host.includes("instagram.com")) result = await parseInstagram(url);
    else if (host.includes("douyin.com") || host.includes("iesdouyin.com")) result = await parseDouyin(url);
    else if (host.includes("xiaohongshu.com") || host.includes("xhslink.com")) result = await parseXhs(url);
    else
      return NextResponse.json(
        { error: "暂只支持 Instagram、抖音、小红书链接" },
        { status: 400 }
      );
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "解析失败" }, { status: 500 });
  }
}
