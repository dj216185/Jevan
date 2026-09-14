import { flushSync } from "react-dom";

/** A single image plane moves between the two real crops. Text is never scaled.
 * The overlay is inert, temporary, and cancelled by a subsequent interaction. */
export function enterManuscript(commit: () => void, reduced: boolean): void {
  const source = document.querySelector<HTMLImageElement>(".cinema-art img");
  if (!source || typeof source.animate !== "function") { commit(); return; }
  const bitmap = (img: HTMLImageElement): { x: number; y: number; width: number; height: number } => {
    const r = img.getBoundingClientRect();
    const naturalWidth = img.naturalWidth || source.naturalWidth;
    const naturalHeight = img.naturalHeight || source.naturalHeight;
    const scale = Math.max(r.width / naturalWidth, r.height / naturalHeight);
    const width = naturalWidth * scale;
    const height = naturalHeight * scale;
    const positions = getComputedStyle(img).objectPosition.split(" ").map(v => parseFloat(v) / 100);
    return { x: r.left + (r.width - width) * (positions[0] ?? .5), y: r.top + (r.height - height) * (positions[1] ?? .5), width, height };
  };
  if (!source.complete || !source.naturalWidth) { commit(); return; }
  const from = bitmap(source);
  const sourceFilter = getComputedStyle(source).filter;
  const overlay = document.createElement("div");
  overlay.className = "manuscript-handoff";
  overlay.setAttribute("aria-hidden", "true");
  const picture = document.createElement("img");
  picture.src = source.currentSrc;
  picture.alt = "";
  Object.assign(picture.style, { position:"absolute", maxWidth:"none", width:from.width + "px", height:from.height + "px", left:"0", top:"0", transformOrigin:"0 0", transform:"translate(" + from.x + "px," + from.y + "px)", filter:getComputedStyle(source).filter });
  const shade = document.createElement("div");
  const originalShade = document.querySelector(".cinema-shade");
  Object.assign(shade.style, { position:"absolute", inset:"0", background:originalShade ? getComputedStyle(originalShade).background : "transparent" });
  overlay.append(picture, shade);
  document.body.append(overlay);
  flushSync(commit);
  const destination = document.querySelector<HTMLImageElement>(".narrative-page .folio-illustration img");
  const frame = destination?.parentElement?.getBoundingClientRect();
  const animations: Animation[] = [];
  let removed = false;
  const cleanup = (): void => {
    if (removed) return;
    removed = true;
    animations.forEach(a => a.cancel());
    overlay.remove();
    document.removeEventListener("pointerdown", cleanup);
    document.removeEventListener("keydown", cleanup);
  };
  document.addEventListener("pointerdown", cleanup, { once: true });
  document.addEventListener("keydown", cleanup, { once: true });
  if (reduced || !destination || !frame) {
    const fade = overlay.animate([{ opacity:1 }, { opacity:0 }], { duration:reduced ? 120 : 250, fill:"forwards" });
    animations.push(fade);
    void fade.finished.then(cleanup, cleanup);
    return;
  }
  const to = bitmap(destination);
  const duration = 1150;
  const timing: KeyframeAnimationOptions = { duration, easing:"cubic-bezier(.22,1,.36,1)", fill:"forwards" };
  animations.push(picture.animate([
    { transform:"translate(" + from.x + "px," + from.y + "px) scale(1)", filter:sourceFilter },
    { transform:"translate(" + to.x + "px," + to.y + "px) scale(" + to.width / from.width + ")", filter:"none" },
  ], timing));
  animations.push(shade.animate([{ opacity:1 }, { opacity:0 }], { ...timing, duration:700 }));
  animations.push(overlay.animate([
    { clipPath:"inset(0px 0px 0px 0px)", backgroundColor:"#321811" },
    { clipPath:"inset(" + frame.top + "px " + Math.max(0, innerWidth - frame.right) + "px " + Math.max(0, innerHeight - frame.bottom) + "px " + frame.left + "px)", backgroundColor:"transparent" },
  ], timing));
  void Promise.all(animations.map(a => a.finished)).then(cleanup, cleanup);
}
