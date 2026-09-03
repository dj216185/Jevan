import { useState } from "react";
import type { OnboardingCard, OnboardingOption } from "@jevan/shared";
import { useT } from "../../i18n/index.js";

/**
 * One renderer per OnboardingCard kind. Shared with ProfileEditor so the two
 * surfaces cannot drift apart — if you change how a field is edited, it changes
 * in both places by construction.
 */

interface BaseProps {
  card: OnboardingCard;
  /** Current value. Loosely typed because each kind narrows it itself. */
  value: unknown;
  onChange: (value: unknown) => void;
  /** Enter should advance in onboarding, but not inside a chips/multi field. */
  onSubmitHint?: () => void;
  autoFocus?: boolean;
}

const inputBase =
  "w-full rounded-lg border border-[rgb(var(--rule))] bg-[rgb(var(--surface-raised))] px-3.5 py-2.5 " +
  "outline-none placeholder:text-[rgb(var(--ink-faint))] focus-visible:border-[rgb(var(--accent))]";

export function CardInput(props: BaseProps): JSX.Element {
  switch (props.card.kind) {
    case "text":
      return <TextField {...props} />;
    case "longtext":
      return <LongField {...props} />;
    case "single":
      return <SingleField {...props} />;
    case "multi":
      return <MultiField {...props} />;
    case "chips":
      return <ChipsField {...props} />;
    default:
      return <TextField {...props} />;
  }
}

function TextField({ card, value, onChange, onSubmitHint, autoFocus }: BaseProps): JSX.Element {
  const text = typeof value === "string" ? value : "";
  return (
    <input
      type="text"
      value={text}
      autoFocus={autoFocus}
      placeholder={card.placeholder ?? ""}
      aria-label={card.question}
      className={inputBase}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          onSubmitHint?.();
        }
      }}
    />
  );
}

function LongField({ card, value, onChange, autoFocus }: BaseProps): JSX.Element {
  const text = typeof value === "string" ? value : "";
  const limit = card.field === "weighing" ? 600 : 400;
  const remaining = limit - text.length;
  return (
    <div>
      <textarea
        value={text}
        rows={4}
        autoFocus={autoFocus}
        maxLength={limit}
        placeholder={card.placeholder ?? ""}
        aria-label={card.question}
        className={`${inputBase} resize-none leading-relaxed`}
        onChange={(e) => onChange(e.target.value)}
      />
      {/* A tender card gets no counter: counting someone's grief down to a
          character limit is the wrong texture entirely. */}
      {card.tender !== true && remaining < 80 ? (
        <p className="mt-1 text-right text-xs tabular-nums text-[rgb(var(--ink-faint))]">
          {remaining}
        </p>
      ) : null}
    </div>
  );
}

function OptionRow({
  option,
  selected,
  role,
  onSelect,
}: {
  option: OnboardingOption;
  selected: boolean;
  role: "radio" | "checkbox";
  onSelect: () => void;
}): JSX.Element {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      tabIndex={role === "radio" ? (selected ? 0 : -1) : 0}
      onClick={onSelect}
      className={
        "flex w-full items-baseline gap-3 rounded-lg border px-3.5 py-2.5 text-left transition-colors " +
        (selected
          ? "border-[rgb(var(--accent))] bg-[rgb(var(--accent)/0.1)]"
          : "border-[rgb(var(--rule))] hover:border-[rgb(var(--rule-strong))]")
      }
    >
      <span
        aria-hidden="true"
        className={
          "mt-1.5 h-2 w-2 shrink-0 rounded-full " +
          (selected ? "bg-[rgb(var(--accent))]" : "bg-[rgb(var(--ink)/0.18)]")
        }
      />
      <span>
        <span className="block text-[rgb(var(--ink))]">{option.label}</span>
        <span className="block text-sm text-[rgb(var(--ink-muted))]">{option.hint}</span>
      </span>
    </button>
  );
}

/** A real radiogroup with arrow-key movement — these options deserve room. */
function SingleField({ card, value, onChange }: BaseProps): JSX.Element {
  const options = card.options ?? [];
  const selected = typeof value === "string" ? value : null;
  const activeIndex = Math.max(
    options.findIndex((o) => o.value === selected),
    0,
  );

  return (
    <div
      role="radiogroup"
      aria-label={card.question}
      className="flex flex-col gap-2"
      onKeyDown={(e) => {
        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
        e.preventDefault();
        const delta = e.key === "ArrowDown" ? 1 : -1;
        const nextIdx = Math.min(Math.max(activeIndex + delta, 0), options.length - 1);
        const nextOpt = options[nextIdx];
        if (nextOpt !== undefined) onChange(nextOpt.value);
      }}
    >
      {options.map((o) => (
        <OptionRow
          key={o.value}
          option={o}
          role="radio"
          selected={selected === o.value}
          // Re-selecting clears it, so a mis-tap is undoable without a Skip.
          onSelect={() => onChange(selected === o.value ? null : o.value)}
        />
      ))}
    </div>
  );
}

function MultiField({ card, value, onChange }: BaseProps): JSX.Element {
  const options = card.options ?? [];
  const selected = Array.isArray(value) ? (value as string[]) : [];
  return (
    <div role="group" aria-label={card.question} className="flex flex-col gap-2">
      {options.map((o) => (
        <OptionRow
          key={o.value}
          option={o}
          role="checkbox"
          selected={selected.includes(o.value)}
          onSelect={() =>
            onChange(
              selected.includes(o.value)
                ? selected.filter((v) => v !== o.value)
                : [...selected, o.value],
            )
          }
        />
      ))}
    </div>
  );
}

function ChipsField({ card, value, onChange, autoFocus }: BaseProps): JSX.Element {
  const t = useT();
  const chips = Array.isArray(value) ? (value as string[]) : [];
  const [draft, setDraft] = useState("");

  const add = (): void => {
    const v = draft.trim();
    if (v.length === 0 || chips.includes(v) || chips.length >= 8) {
      setDraft("");
      return;
    }
    onChange([...chips, v]);
    setDraft("");
  };

  return (
    <div>
      {chips.length > 0 ? (
        <ul className="mb-2.5 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <li key={c}>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[rgb(var(--accent)/0.3)] bg-[rgb(var(--accent)/0.08)] py-1 pl-3 pr-1.5 text-sm">
                {c}
                <button
                  type="button"
                  aria-label={`Remove ${c}`}
                  onClick={() => onChange(chips.filter((x) => x !== c))}
                  className="rounded-full px-1 text-[rgb(var(--ink-muted))] hover:text-[rgb(var(--ink))]"
                >
                  ×
                </button>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <input
        type="text"
        value={draft}
        autoFocus={autoFocus}
        placeholder={card.placeholder ?? t("onboarding.placeholderChips")}
        aria-label={card.question}
        className={inputBase}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={add}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.nativeEvent.isComposing) {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && draft.length === 0 && chips.length > 0) {
            // Backspace on an empty input removes the last chip — the behaviour
            // people already expect from every tag input they have used.
            e.preventDefault();
            onChange(chips.slice(0, -1));
          }
        }}
      />
    </div>
  );
}
