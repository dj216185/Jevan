import { useSyncExternalStore } from "react";
import { SpeakerSimpleHigh, SpeakerSimpleSlash } from "@phosphor-icons/react";
import { useT } from "../../i18n/index.js";
import {
  getBackgroundScoreSnapshot,
  subscribeBackgroundScore,
  toggleBackgroundScore,
} from "../../lib/backgroundScore.js";

export function AmbientFlute(): JSX.Element {
  const t = useT();
  const { playing } = useSyncExternalStore(
    subscribeBackgroundScore,
    getBackgroundScoreSnapshot,
    getBackgroundScoreSnapshot,
  );

  return (
    <button
      type="button"
      className="ambient-flute"
      aria-pressed={playing}
      aria-label={playing ? t("audio.turnOff") : t("audio.turnOn")}
      onClick={() => void toggleBackgroundScore()}
    >
      {playing ? <SpeakerSimpleHigh size={18} weight="fill" aria-hidden="true" /> : <SpeakerSimpleSlash size={18} aria-hidden="true" />}
      <span>{playing ? t("audio.on") : t("audio.off")}</span>
    </button>
  );
}
