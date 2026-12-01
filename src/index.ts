export interface Env {
  BUCKET: R2Bucket;
  FALLBACK_URL: string;
  PREROLL_SECONDS?: string;
  ACCESS_TOKEN?: string;
}

const VRCHAT_UA = /stagefright|NSPlayer|WMFSDK|libmf|UnityPlayer|ExoPlayer/i;
const TRACK_PREFIX = "/tracks/";

export default {
  async fetch(req: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/" || url.pathname === "/health") {
      return json({ ok: true, service: "avpro-proxy" });
    }

    if (!url.pathname.startsWith(TRACK_PREFIX)) {
      return new Response("Not Found", { status: 404 });
    }

    const key = decodeURIComponent(url.pathname.slice(TRACK_PREFIX.length));
    if (!key || key.includes("..") || key.includes("/")) {
      return new Response("Bad Request", { status: 400 });
    }

    if (env.ACCESS_TOKEN) {
      const t = url.searchParams.get("t");
      if (t !== env.ACCESS_TOKEN) {
        return new Response("Forbidden", { status: 403 });
      }
    }

    const ua = req.headers.get("User-Agent") ?? "";

    console.log(
      JSON.stringify({
        path: url.pathname,
        ua,
        method: req.method,
        cf_ray: req.headers.get("cf-ray"),
      })
    );

    const objectKey = `${key}.mp4`;

    if (!VRCHAT_UA.test(ua)) {
      const meta = await env.BUCKET.head(objectKey);
      const perTrackRedirect = meta?.customMetadata?.redirect_url;
      const target = perTrackRedirect ?? env.FALLBACK_URL;
      return Response.redirect(target, 302);
    }

    const rangeHeader = req.headers.get("range");
    const range = rangeHeader ? parseRange(rangeHeader) : undefined;
    if (range === null) {
      return rangeError(env.BUCKET, objectKey);
    }

    let obj: R2ObjectBody | null;
    try {
      obj = range
        ? await env.BUCKET.get(objectKey, { range })
        : await env.BUCKET.get(objectKey);
    } catch (error) {
      // Convert only R2's unsatisfiable-range error to 416.
      if (range && error instanceof Error && error.message.endsWith("(10039)")) {
        return rangeError(env.BUCKET, objectKey);
      }
      throw error;
    }

    if (!obj) {
      return new Response("Not Found", { status: 404 });
    }

    const headers = new Headers();
    obj.writeHttpMetadata(headers);
    headers.set("etag", obj.httpEtag);
    headers.set("Content-Type", "video/mp4");
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "public, max-age=300, must-revalidate");

    if (range) {
      const r = resolveRange(range, obj.size);
      if (!r) {
        await obj.body.cancel();
        return unsatisfiableRange(obj.size);
      }
      const start = r.offset;
      const end = r.offset + r.length - 1;
      headers.set("Content-Range", `bytes ${start}-${end}/${obj.size}`);
      headers.set("Content-Length", String(r.length));
      return new Response(obj.body, { status: 206, headers });
    }

    headers.set("Content-Length", String(obj.size));
    return new Response(obj.body, { status: 200, headers });
  },
} satisfies ExportedHandler<Env>;

function parseRange(header: string): R2Range | null {
  const m = header.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m || (!m[1] && !m[2])) {
    return null;
  }
  if (!m[1]) {
    const suffix = Number(m[2]);
    return Number.isSafeInteger(suffix) && suffix > 0 ? { suffix } : null;
  }

  const offset = Number(m[1]);
  if (!Number.isSafeInteger(offset)) {
    return null;
  }
  if (!m[2]) {
    return { offset };
  }
  const end = Number(m[2]);
  const length = end - offset + 1;
  if (!Number.isSafeInteger(end) || end < offset || !Number.isSafeInteger(length)) {
    return null;
  }
  return { offset, length };
}

function resolveRange(range: R2Range, size: number): { offset: number; length: number } | null {
  const length = "suffix" in range
    ? Math.min(range.suffix, size)
    : Math.min(range.length ?? size - (range.offset ?? 0), size - (range.offset ?? 0));
  const offset = "suffix" in range ? size - length : range.offset ?? 0;
  return length > 0 && offset < size ? { offset, length } : null;
}

function unsatisfiableRange(size: number): Response {
  return new Response(null, {
    status: 416,
    headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
  });
}

async function rangeError(bucket: R2Bucket, key: string): Promise<Response> {
  const object = await bucket.head(key);
  return object ? unsatisfiableRange(object.size) : new Response("Not Found", { status: 404 });
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
