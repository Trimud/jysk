import { notFound } from "next/navigation";
import { MANUAL_PAGES } from "@/data/manual-pages";
import { catalogSpec } from "@/lib/catalog";
import { buildPlan } from "@/lib/plan";
import { stepKey } from "@/lib/plan/stepkey";
import { withRecipe } from "@/lib/recipes";
import { readReviews } from "../reviews";

/** Dev only: every guide drawn from its manual, with how far its step by step check has got. Each opens in the compare view. */
export default function Page() {
  if (process.env.NODE_ENV !== "development") notFound();
  const rows = Object.keys(MANUAL_PAGES).flatMap((slug) => {
    const spec = slug.includes("@") ? null : withRecipe(catalogSpec(slug));
    if (!spec) return [];
    const plan = buildPlan(spec), seen = readReviews(slug);
    const n = { ok: 0, wrong: 0, left: 0 };
    let first = 0;
    plan.steps.forEach((_, i) => {
      const r = seen[i + 1], is = !r || r.key !== stepKey(plan, i) ? "left" : r.ok ? "ok" : "wrong";
      n[is]++;
      if (is !== "ok") first ||= i + 1;
    });
    return [{ slug, name: `${spec.name} ${spec.variant}`, ...n, first: first || 1 }];
  });
  const sum = (k: "ok" | "wrong" | "left") => rows.reduce((s, r) => s + r[k], 0);
  return (
    <main style={{ maxWidth: 900, margin: "40px auto", padding: "0 20px", fontVariantNumeric: "tabular-nums" }}>
      <h1>Guides against their manuals</h1>
      <p>
        {sum("ok")} steps match, {sum("wrong")} wrong, {sum("left")} to check (never looked at, or changed since).
      </p>
      <table style={{ width: "100%", borderSpacing: "0 6px", textAlign: "left" }}>
        <thead>
          <tr>
            <th>Guide</th>
            <th>Match</th>
            <th>Wrong</th>
            <th>To check</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.slug}>
              <td>
                <a href={`/build/${r.slug}?step=${r.first}&compare=1`} style={{ textDecoration: "underline" }}>
                  {r.name}
                </a>
              </td>
              <td>{r.ok}</td>
              <td>{r.wrong}</td>
              <td>{r.left}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </main>
  );
}
