"use client";

import { useEffect, useState, type RefObject } from "react";
import type { Plan } from "@/lib/types";
import { stepKey } from "@/lib/plan/stepkey";
import type { Reviews } from "@/app/dev/reviews";
import type { StageHandle } from "../StageView";
import { manualPage } from "./StepPanel";
import css from "./ManualDock.module.css";

/**
 * Dev only: JYSK's manual page beside the guide's own step, to compare the two and save a verdict on each step
 * (scripts/qa/reviews). The drawing stays live: turn it, scrub it, then say what differs. A "wrong" keeps the
 * angle and the moment that were on screen, so whoever fixes it sees the same thing.
 */
export default function ManualDock({ plan, step, stage, onStep }: Readonly<{ plan: Plan; step: number; stage: RefObject<StageHandle | null>; onStep: (i: number) => void }>) {
  const { slug, layout } = plan.spec;
  const url = `/dev/manual/${encodeURIComponent(slug + (layout ? `@${layout}` : ""))}`;
  const [pages, setPages] = useState(0);
  const [reviews, setReviews] = useState<Reviews>({});
  const [flip, setFlip] = useState<{ step: number; page: number } | null>(null);
  const [big, setBig] = useState(false);
  const [draft, setDraft] = useState<{ step: number; text: string } | null>(null);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    let alive = true;
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then(
        (j: { pages: number; reviews: Reviews }) => {
          if (!alive) return;
          setPages(j.pages);
          setReviews(j.reviews);
          setFailed("");
        },
        (e: Error) => alive && setFailed(`The manual didn't load (${e.message})`),
      );
    return () => {
      alive = false;
    };
  }, [url]);

  // the page this step is drawn on, until another is turned to; with none known, the last one turned to
  const own = manualPage(plan, step);
  const page = own && flip?.step !== step ? own : (flip?.page ?? 1);
  const state = (i: number) => {
    const r = reviews[i + 1];
    return !r ? "" : r.key !== stepKey(plan, i) ? "changed" : r.ok ? "ok" : "wrong";
  };
  const now = reviews[step + 1];
  const note = draft?.step === step ? draft.text : (now?.note ?? "");

  const save = async (ok: boolean) => {
    const r = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ step: step + 1, ok, note, key: stepKey(plan, step), view: ok ? undefined : stage.current?.view() }),
    }).catch(() => null);
    if (!r?.ok) return setFailed("Not saved: try again");
    setFailed("");
    setReviews((await r.json()) as Reviews);
    setDraft(null);
    if (ok && step + 1 < plan.steps.length) onStep(step + 1);
  };

  const is = state(step);
  return (
    // the guide's own shortcuts (arrows, R, space) stay out of the note
    <section className={css.dock} aria-label="JYSK's manual" onKeyDown={(e) => (e.target as HTMLElement).tagName === "TEXTAREA" && e.stopPropagation()}>
      <div className={css.bar}>
        {plan.steps.map((s, i) => (
          <button key={s.n} className={css[state(i)]} aria-current={i === step ? "step" : undefined} onClick={() => onStep(i)} title={s.title}>
            {i + 1}
          </button>
        ))}
      </div>
      <div className={css.page + (big ? ` ${css.big}` : "")}>
        {/* eslint-disable-next-line @next/next/no-img-element -- a local picture, in development only */}
        {pages > 0 && <img src={`${url}?page=${page}`} alt={`Manual page ${page}`} onClick={() => setBig(!big)} />}
      </div>
      <div className={css.bar}>
        <button onClick={() => setFlip({ step, page: Math.max(1, page - 1) })} aria-label="Previous manual page">
          &lsaquo;
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button onClick={() => setFlip({ step, page: Math.min(pages, page + 1) })} aria-label="Next manual page">
          &rsaquo;
        </button>
        <span role="status">{failed || (is === "changed" ? "Changed since you checked it" : is === "ok" ? "Checked: matches" : is === "wrong" ? "Marked wrong" : "Not checked yet")}</span>
        <textarea value={note} onChange={(e) => setDraft({ step, text: e.target.value })} placeholder="What differs from the manual?" aria-label="What differs from the manual" />
        <button className={css.ok} onClick={() => save(true)}>
          Matches, next
        </button>
        <button className={css.wrong} onClick={() => save(false)} disabled={!note.trim()}>
          Wrong, save this view
        </button>
      </div>
    </section>
  );
}
