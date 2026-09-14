import { useEffect, useState } from "react";

const HERO_SCENES = ["arrival", "listening", "resolve"] as const;

export function HeroSequence({ paused, reduced }: { paused: boolean; reduced: boolean }): JSX.Element {
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (paused || reduced) return;
    const timer = window.setInterval(() => setActive((current) => (current + 1) % HERO_SCENES.length), 4000);
    return () => window.clearInterval(timer);
  }, [paused, reduced]);

  return (
    <div className="cinema-art" aria-hidden="true">
      {HERO_SCENES.map((scene, index) => (
        <picture key={scene} className="cinema-slide" data-active={index === active}>
          <source media="(max-width: 700px)" srcSet={`/art/hero/${scene}-768.webp`} />
          <img
            src={`/art/hero/${scene}-1600.webp`}
            alt=""
            width="1600"
            height="900"
            fetchPriority={index === 0 ? "high" : "auto"}
            loading={index === 0 ? "eager" : "lazy"}
          />
        </picture>
      ))}
      <div className="cinema-sequence-dots">
        {HERO_SCENES.map((scene, index) => <span key={scene} data-active={index === active} />)}
      </div>
    </div>
  );
}
