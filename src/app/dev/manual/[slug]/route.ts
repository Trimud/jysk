import { execFile } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { catalogSpec } from "@/lib/catalog";
import { fromApp } from "@/lib/together";
import { readReviews, saveReview } from "../../reviews";

/**
 * Dev only, for the guide's compare view: a product's manual page as a picture (?page=N), or how many pages it has and
 * the saved verdicts. JYSK's pages stay in .qa (git ignores it) and are never served in production.
 */
const run = promisify(execFile);
const gone = () => new Response(null, { status: 404 });

async function pdfOf(slug: string) {
  const url = catalogSpec(slug)?.manual;
  if (!url) return null;
  const dir = path.join(/* turbopackIgnore: true */ process.cwd(), ".qa/manual", slug), pdf = path.join(dir, "manual.pdf");
  if (existsSync(/* turbopackIgnore: true */ pdf)) return pdf;
  const r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  const body = Buffer.from(await r.arrayBuffer());
  if (!r.ok || body.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error(`no manual at ${url} (${r.status})`);
  mkdirSync(/* turbopackIgnore: true */ dir, { recursive: true });
  writeFileSync(/* turbopackIgnore: true */ pdf, body);
  return pdf;
}

type Ctx = { params: Promise<{ slug: string }> };
/** The slug names files: only a plain one, with or without its layout ("slug@C,R"). */
const nameOf = async ({ params }: Ctx) => {
  const slug = decodeURIComponent((await params).slug);
  return /^[\w-]+(@[\w,-]+)?$/.test(slug) ? slug : null;
};

export async function GET(req: Request, ctx: Ctx) {
  if (process.env.NODE_ENV !== "development") return gone();
  const slug = await nameOf(ctx);
  const pdf = slug && (await pdfOf(slug.split("@")[0]));
  if (!pdf) return gone();
  const page = new URL(req.url).searchParams.get("page");
  if (page === null) {
    const { stdout } = await run("pdfinfo", [pdf]);
    return Response.json({ pages: Number(/Pages:\s+(\d+)/.exec(stdout)?.[1] ?? 0), reviews: readReviews(slug) });
  }
  if (!/^\d{1,3}$/.test(page)) return gone();
  const { stdout } = await run("pdftoppm", ["-r", "200", "-f", page, "-l", page, "-gray", "-png", pdf], { encoding: "buffer", maxBuffer: 1 << 26 });
  return stdout.length ? new Response(new Uint8Array(stdout), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=3600" } }) : gone();
}

export async function POST(req: Request, ctx: Ctx) {
  if (process.env.NODE_ENV !== "development" || !fromApp(req)) return gone();
  const slug = await nameOf(ctx);
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const step = Number(b.step), v = b.view as Record<string, unknown> | undefined;
  if (!slug || !catalogSpec(slug) || !Number.isInteger(step) || step < 1 || typeof b.ok !== "boolean" || typeof b.key !== "string") return Response.json({ error: "bad" }, { status: 400 });
  const num = (x: unknown) => Math.round((Number(x) || 0) * 100) / 100;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, 2000) : "";
  return Response.json(saveReview(slug, step, { ok: b.ok, ...(note ? { note } : {}), key: b.key, at: new Date().toISOString(), ...(v ? { view: { az: num(v.az), el: num(v.el), t: num(v.t) } } : {}) }));
}
