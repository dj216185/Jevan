import { forwardRef } from "react";

const words = ["कर्म", "योग", "धर्म", "शान्ति", "ज्ञान", "आत्मन्", "फल", "समत्वम्", "श्रद्धा", "मुक्ति"];

export const LivingScriptureField = forwardRef<HTMLDivElement, { active: boolean }>(
  function LivingScriptureField({ active }, ref): JSX.Element {
    return (
      <div
        ref={ref}
        className="living-scripture-field"
        data-active={active ? "true" : "false"}
        aria-hidden="true"
      >
        {words.map((word) => (
          <span key={word} className="living-scripture-glyph" lang="sa">{word}</span>
        ))}
      </div>
    );
  },
);
