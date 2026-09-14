import { useRef, useState } from "react";
import type { CorpusStory } from "@jevan/shared";
import { useT } from "../../i18n/index.js";

export function ChapterRidge({ story }: { story: CorpusStory }): JSX.Element {
  const t = useT();
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const current = story.chapters[active];
  const longest = Math.max(1, ...story.chapters.map(chapter => chapter.verses));
  return <figure>
    <div className="chapter-contents" role="group" aria-label={t("story.chaptersLabel")} onKeyDown={e => {
      const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" ? 6 : e.key === "ArrowUp" ? -6 : 0;
      if (!delta && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault(); e.stopPropagation();
      const next = e.key === "Home" ? 0 : e.key === "End" ? story.chapters.length - 1 : Math.max(0, Math.min(active + delta, story.chapters.length - 1));
      setActive(next); buttons.current[next]?.focus();
    }}>
      {story.chapters.map((chapter, i) => <button type="button" key={chapter.chapter} ref={el => { buttons.current[i] = el; }} tabIndex={i === active ? 0 : -1} aria-pressed={i === active} aria-label={chapter.chapter + ". " + chapter.title + ", " + t("story.chapterVerses", { n: String(chapter.verses) })} onClick={() => setActive(i)}><span>{String(chapter.chapter).padStart(2, "0")}</span><small>{chapter.verses}</small><i aria-hidden="true" style={{ width: (chapter.verses / longest * 100) + "%" }} /></button>)}
    </div>
    <figcaption className="chapter-readout" aria-live="polite" aria-atomic="true">
      {current && <><h3 lang="en">{current.chapter}. {current.title}</h3><p>{t("story.chapterVerses", { n: String(current.verses) })}</p></>}
    </figcaption>
  </figure>;
}
