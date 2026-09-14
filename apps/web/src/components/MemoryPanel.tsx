import { useEffect, useMemo, useRef, useState } from "react";
import {
  compareRefs,
  type Language,
  type MemoryItem,
  type MemoryItemKind,
  type MemoryView,
  type UserProfile,
} from "@jevan/shared";
import { useBackgroundInert } from "../hooks/useBackgroundInert.js";
import { useT } from "../i18n/index.js";
import { useJevan } from "../lib/store.js";
import { ProfileEditor } from "./ProfileEditor.js";

/** A transparent, reader-controlled view of every durable input to the prompt. */
export function MemoryPanel(): JSX.Element | null {
  const t = useT();
  const open = useJevan((s) => s.memoryOpen);
  const setOpen = useJevan((s) => s.setMemoryOpen);
  const memory = useJevan((s) => s.memory);
  const profile = useJevan((s) => s.profile);
  const lang = useJevan((s) => s.lang);
  const busy = useJevan((s) => s.memoryBusy);
  const error = useJevan((s) => s.memoryError);
  const loadMemory = useJevan((s) => s.loadMemory);
  const forgetMemoryItem = useJevan((s) => s.forgetMemoryItem);
  const forgetMemoryKind = useJevan((s) => s.forgetMemoryKind);
  const setMemoryEnabled = useJevan((s) => s.setMemoryEnabled);
  const savePinnedMemory = useJevan((s) => s.savePinnedMemory);
  const forgetAll = useJevan((s) => s.forgetAll);
  const restartOnboarding = useJevan((s) => s.restartOnboarding);

  const [editingProfile, setEditingProfile] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmingRestart, setConfirmingRestart] = useState(false);
  const [note, setNote] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | undefined>();
  const panel = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef<Element | null>(null);
  const modalRoot = useRef<HTMLDivElement>(null);
  useBackgroundInert(open, modalRoot);

  useEffect(() => {
    if (!open) return;
    void loadMemory();
    restoreFocus.current = document.activeElement;
    panel.current?.focus();
    return () => {
      if (restoreFocus.current instanceof HTMLElement) restoreFocus.current.focus();
      setConfirming(false);
      setConfirmingRestart(false);
    };
  }, [open, loadMemory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
      }
      if (event.key !== "Tab" || panel.current === null) return;
      const focusables = panel.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), details, [tabindex]:not([tabindex="-1"])',
      );
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (first === undefined || last === undefined) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const grouped = useMemo(() => {
    const items = memory?.items ?? [];
    return {
      personal: items.filter((item) => item.kind === "personal"),
      topics: items.filter((item) => item.kind === "topic"),
      pinned: items.filter((item) => item.kind === "pinned"),
      verses: [...items.filter((item) => item.kind === "verse")].sort((a, b) =>
        compareRefs(a.value, b.value),
      ),
    };
  }, [memory]);

  if (!open) return null;

  const aboutYou = describeProfile(profile, lang);
  const saveNote = async (): Promise<void> => {
    const value = note.trim();
    if (value === "") return;
    try {
      await savePinnedMemory(value, editingNoteId);
      setNote("");
      setEditingNoteId(undefined);
    } catch {
      // The store exposes the error inline and preserves the draft for retry.
    }
  };

  return (
    <div ref={modalRoot} className="fixed inset-0 z-40 flex items-end sm:items-stretch sm:justify-end">
      <div
        className="absolute inset-0 bg-[rgb(var(--ink)/0.3)] backdrop-blur-[2px]"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={t("memory.title")}
        aria-busy={busy}
        className="relative z-10 flex max-h-[92dvh] w-full flex-col overflow-y-auto overscroll-contain rounded-t-2xl border-t border-[rgb(var(--rule))] bg-[rgb(var(--surface))] px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-3 outline-none shadow-lift animate-[sheet-in_280ms_var(--ease-drawer)_both] sm:h-full sm:max-h-none sm:max-w-[32rem] sm:rounded-none sm:border-l sm:border-t-0 sm:px-7 sm:pt-6 sm:pb-6 sm:animate-[drawer-right-in_280ms_var(--ease-drawer)_both]"
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[rgb(var(--rule))] sm:hidden" aria-hidden="true" />
        <header className="sticky top-0 z-10 mb-5 flex items-center justify-between gap-3 bg-[rgb(var(--surface)/0.94)] py-2 backdrop-blur-md">
          <div>
            <p className="mb-1 text-[0.65rem] tracking-[0.12em] text-[rgb(var(--accent-deep))]">{t("brand.name")}</p>
            <h2 className="font-serif text-[1.35rem] text-[rgb(var(--ink))]">{t("memory.title")}</h2>
          </div>
          <button type="button" onClick={() => setOpen(false)} className="btn-quiet min-h-11 px-3">
            {t("misc.close")}
          </button>
        </header>

        {error !== null ? (
          <div role="alert" className="mb-5 rounded-xl border border-[rgb(var(--danger)/0.4)] bg-[rgb(var(--danger)/0.06)] p-3 text-sm text-[rgb(var(--ink))]">
            <p>{memory === null ? t("memory.loadError") : t("memory.actionError")}</p>
            <button type="button" className="mt-2 min-h-11 text-[rgb(var(--accent-deep))] underline underline-offset-4" onClick={() => void loadMemory()}>
              {t("memory.retry")}
            </button>
          </div>
        ) : null}

        <section className="mb-7 rounded-2xl border border-[rgb(var(--accent)/0.22)] bg-[rgb(var(--accent-soft)/0.45)] p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h3 className="font-serif text-lg text-[rgb(var(--ink))]">{t("memory.useTitle")}</h3>
              <p className="mt-1 text-sm leading-relaxed text-[rgb(var(--ink-muted))]">{t("memory.useBody")}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={memory?.enabled ?? true}
              disabled={memory === null || busy}
              onClick={() => void setMemoryEnabled(!(memory?.enabled ?? true)).catch(() => undefined)}
              className={`relative h-8 w-14 shrink-0 rounded-full border transition-colors duration-200 ${memory?.enabled !== false ? "border-[rgb(var(--accent))] bg-[rgb(var(--accent))]" : "border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken))]"}`}
            >
              <span className={`absolute left-1 top-1 size-6 rounded-full bg-white shadow-sm transition-transform duration-200 ${memory?.enabled !== false ? "translate-x-6" : "translate-x-0"}`} />
              <span className="sr-only">{memory?.enabled !== false ? t("memory.on") : t("memory.off")}</span>
            </button>
          </div>
          {memory?.enabled === false ? <p className="mt-3 text-xs leading-relaxed text-[rgb(var(--ink-faint))]">{t("memory.paused")}</p> : null}
        </section>

        <section className="mb-8">
          <SectionHeading title={t("memory.aboutYou")} />
          {editingProfile ? (
            <>
              <ProfileEditor />
              <button type="button" onClick={() => setEditingProfile(false)} className="btn-quiet mt-5">{t("onboarding.editDone")}</button>
            </>
          ) : aboutYou.length === 0 ? (
            <p className="text-[rgb(var(--ink-muted))]">{t("memory.youHaventTold")} <button type="button" onClick={() => setEditingProfile(true)} className="min-h-11 text-[rgb(var(--accent-deep))] underline underline-offset-4">{t("memory.addSomething")}</button></p>
          ) : (
            <>
              <ul className="flex flex-col gap-2">{aboutYou.map((line) => <li key={line} className="text-pretty leading-relaxed text-[rgb(var(--ink-muted))]">{line}</li>)}</ul>
              <button type="button" onClick={() => setEditingProfile(true)} className="mt-2 min-h-11 text-sm text-[rgb(var(--accent-deep))] underline underline-offset-4">{t("memory.edit")}</button>
            </>
          )}
        </section>

        <section className="mb-8">
          <SectionHeading title={t("memory.notes")} subtitle={t("memory.notesBody")} />
          <div className="flex gap-2">
            <input
              value={note}
              maxLength={240}
              disabled={busy}
              onChange={(event) => setNote(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter") void saveNote(); }}
              placeholder={t("memory.notePlaceholder")}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface))] px-3 text-sm text-[rgb(var(--ink))] outline-none transition-shadow focus:border-[rgb(var(--accent))] focus:ring-2 focus:ring-[rgb(var(--accent)/0.16)]"
            />
            <button type="button" disabled={busy || note.trim() === ""} onClick={() => void saveNote()} className="min-h-11 rounded-xl bg-[rgb(var(--ink))] px-4 text-sm text-[rgb(var(--surface))] disabled:opacity-40">
              {editingNoteId === undefined ? t("memory.addNote") : t("memory.saveNote")}
            </button>
          </div>
          {editingNoteId !== undefined ? <button type="button" className="mt-2 min-h-11 text-sm text-[rgb(var(--ink-muted))] underline underline-offset-4" onClick={() => { setEditingNoteId(undefined); setNote(""); }}>{t("memory.cancelEdit")}</button> : null}
          {grouped.pinned.length > 0 ? (
            <ItemList heading="" items={grouped.pinned} kind="pinned" lang={lang} busy={busy} onForget={forgetMemoryItem} onForgetKind={forgetMemoryKind} onEdit={(item) => { setEditingNoteId(item.id); setNote(item.value); }} />
          ) : null}
        </section>

        <section className="mb-8">
          <SectionHeading title={t("memory.whatTalkedAbout")} />
          {memory === null && error === null ? <Skeleton /> : grouped.topics.length === 0 && grouped.personal.length === 0 ? <p className="text-[rgb(var(--ink-muted))]">{t("memory.nothingYet")}</p> : (
            <div className="flex flex-col gap-5">
              {grouped.personal.length > 0 ? <ItemList heading={t("memory.thingsMentioned")} items={grouped.personal} kind="personal" lang={lang} busy={busy} onForget={forgetMemoryItem} onForgetKind={forgetMemoryKind} /> : null}
              {grouped.topics.length > 0 ? <ItemList heading={t("memory.themes")} items={grouped.topics} kind="topic" lang={lang} busy={busy} onForget={forgetMemoryItem} onForgetKind={forgetMemoryKind} /> : null}
            </div>
          )}
        </section>

        <section className="mb-8">
          <SectionHeading title={t("memory.versesShown")} />
          {memory === null && error === null ? <Skeleton /> : grouped.verses.length === 0 ? <p className="text-[rgb(var(--ink-muted))]">{t("memory.noneYet")}</p> : <ItemList heading="" items={grouped.verses} kind="verse" lang={lang} busy={busy} onForget={forgetMemoryItem} onForgetKind={forgetMemoryKind} compact />}
        </section>

        <section className="mb-8">
          <button type="button" onClick={() => setShowPrompt((value) => !value)} aria-expanded={showPrompt} className="min-h-11 text-left text-sm text-[rgb(var(--ink-muted))] underline underline-offset-4 hover:text-[rgb(var(--ink))]">
            {showPrompt ? t("memory.hideNote") : t("memory.showNote")} {t("memory.exactNote")}
          </button>
          {showPrompt ? <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-[rgb(var(--rule))] bg-[rgb(var(--surface-sunken))] p-3 font-mono text-xs leading-relaxed text-[rgb(var(--ink-muted))]">{memory?.promptPreview.length ? memory.promptPreview : t("memory.nothingYetParen")}</pre> : null}
        </section>

        <div className="fade-rule mb-5" />
        <footer className="mt-auto">
          <p className="mb-4 text-xs leading-relaxed text-[rgb(var(--ink-faint))]">{storageMessage(memory, t)}</p>
          {confirming ? (
            <ConfirmBox text={t("memory.deleteConfirm")} confirm={t("memory.yesForget")} cancel={t("memory.keepIt")} busy={busy} danger onConfirm={() => void forgetAll().then(() => setConfirming(false)).catch(() => undefined)} onCancel={() => setConfirming(false)} />
          ) : <button type="button" onClick={() => setConfirming(true)} className="min-h-11 px-2 text-sm text-[rgb(var(--danger))] underline underline-offset-4">{t("memory.forgetEverything")}</button>}

          <div className="mt-4 border-t border-[rgb(var(--rule))] pt-4">
            <h4 className="mb-1.5 text-sm text-[rgb(var(--ink-muted))]">{t("memory.startOver")}</h4>
            <p className="mb-3 text-xs text-[rgb(var(--ink-faint))]">{t("memory.startOverBody")}</p>
            {confirmingRestart ? <ConfirmBox text={t("memory.startOverConfirm")} confirm={t("memory.yesStartOver")} cancel={t("memory.keepIt")} busy={busy} onConfirm={() => void restartOnboarding().then(() => setConfirmingRestart(false)).catch(() => undefined)} onCancel={() => setConfirmingRestart(false)} /> : <button type="button" onClick={() => setConfirmingRestart(true)} className="min-h-11 px-2 text-sm text-[rgb(var(--ink-muted))] underline underline-offset-4 hover:text-[rgb(var(--ink))]">{t("memory.reAnswer")}</button>}
          </div>
        </footer>
      </div>
    </div>
  );
}

function SectionHeading({ title, subtitle }: { title: string; subtitle?: string }): JSX.Element {
  return <div className="mb-3"><h3 className="font-serif text-lg text-[rgb(var(--ink-muted))]">{title}</h3>{subtitle ? <p className="mt-1 text-sm leading-relaxed text-[rgb(var(--ink-faint))]">{subtitle}</p> : null}</div>;
}

function ItemList({ heading, items, kind, lang, busy, compact = false, onForget, onForgetKind, onEdit }: {
  heading: string;
  items: MemoryItem[];
  kind: MemoryItemKind;
  lang: Language;
  busy: boolean;
  compact?: boolean;
  onForget: (id: string) => Promise<void>;
  onForgetKind: (kind: MemoryItemKind) => Promise<void>;
  onEdit?: (item: MemoryItem) => void;
}): JSX.Element {
  const t = useT();
  const [confirmClear, setConfirmClear] = useState(false);
  const sectionName = heading || (kind === "verse" ? t("memory.versesShown") : t("memory.notes"));
  return <div className={heading === "" ? "mt-3" : ""}>
    <div className="mb-1 flex items-center justify-between gap-3">
      {heading !== "" ? <h4 className="text-xs text-[rgb(var(--ink-faint))]">{heading}</h4> : <span />}
      {confirmClear ? <span className="flex items-center gap-2 text-xs"><span className="text-[rgb(var(--ink-muted))]">{t("memory.clearConfirm", { section: sectionName })}</span><button type="button" disabled={busy} className="min-h-11 text-[rgb(var(--danger))] underline underline-offset-4" onClick={() => void onForgetKind(kind).then(() => setConfirmClear(false)).catch(() => undefined)}>{t("memory.yesClear")}</button><button type="button" className="min-h-11 text-[rgb(var(--ink-muted))]" onClick={() => setConfirmClear(false)}>{t("memory.cancelEdit")}</button></span> : <button type="button" disabled={busy} className="min-h-11 text-xs text-[rgb(var(--ink-faint))] underline underline-offset-4 hover:text-[rgb(var(--danger))]" onClick={() => setConfirmClear(true)}>{t("memory.clearSection", { section: sectionName })}</button>}
    </div>
    <ul className={compact ? "flex flex-wrap gap-2" : "flex flex-col"}>
      {items.map((item) => <li key={item.id} className={compact ? "inline-flex items-center rounded-xl border border-[rgb(var(--accent)/0.24)] bg-[rgb(var(--accent-soft))] pl-3 text-sm tabular-nums text-[rgb(var(--accent-deep))]" : "flex items-start justify-between gap-3 border-b border-[rgb(var(--rule))] py-2.5"}>
        <div className="min-w-0">
          <p className="break-words text-pretty text-[rgb(var(--ink))]">{item.value}</p>
          {!compact ? <p className="mt-1 text-[0.7rem] text-[rgb(var(--ink-faint))]">{reasonLabel(item, t)} · {t("memory.lastSeen", { date: formatDate(item.lastSeen, lang) })}{item.count > 1 ? ` · ${t("memory.times", { count: String(item.count) })}` : ""}</p> : null}
        </div>
        <span className="flex shrink-0 items-center">
          {onEdit ? <button type="button" disabled={busy} aria-label={t("memory.editItem", { value: item.value })} onClick={() => onEdit(item)} className="inline-flex min-h-11 items-center px-2 text-xs text-[rgb(var(--accent-deep))] underline underline-offset-4">{t("memory.edit")}</button> : null}
          <button type="button" disabled={busy} aria-label={t("memory.forgetItem", { value: item.value })} onClick={() => void onForget(item.id).catch(() => undefined)} className="inline-flex size-11 items-center justify-center rounded-lg text-lg text-[rgb(var(--ink-faint))] hover:text-[rgb(var(--danger))]">×</button>
        </span>
      </li>)}
    </ul>
  </div>;
}

function ConfirmBox({ text, confirm, cancel, busy, danger = false, onConfirm, onCancel }: { text: string; confirm: string; cancel: string; busy: boolean; danger?: boolean; onConfirm: () => void; onCancel: () => void }): JSX.Element {
  return <div className="rounded-xl border border-[rgb(var(--danger)/0.55)] bg-[rgb(var(--danger)/0.04)] p-3"><p className="text-sm leading-relaxed text-[rgb(var(--ink))]">{text}</p><div className="mt-3 flex gap-3"><button type="button" disabled={busy} onClick={onConfirm} className={`min-h-11 rounded-lg px-3 text-sm font-medium text-white disabled:opacity-50 ${danger ? "bg-[rgb(var(--danger))]" : "bg-[rgb(var(--accent))]"}`}>{confirm}</button><button type="button" disabled={busy} className="btn-quiet" onClick={onCancel}>{cancel}</button></div></div>;
}

function Skeleton(): JSX.Element {
  return <ul className="flex flex-col gap-2" aria-hidden="true">{[0, 1, 2].map((item) => <li key={item} className="h-5 animate-pulse rounded bg-[rgb(var(--surface-sunken))]" />)}</ul>;
}

function reasonLabel(item: MemoryItem, t: ReturnType<typeof useT>): string {
  if (item.reason === "verse-cited") return t("memory.whyVerse");
  if (item.reason === "reader-pinned") return t("memory.whyPinned");
  return t("memory.whyMentioned");
}

function formatDate(value: number, lang: Language): string {
  return new Intl.DateTimeFormat(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" }).format(value);
}

function storageMessage(memory: MemoryView | null, t: ReturnType<typeof useT>): string {
  if (memory === null || memory.storage === "session" || memory.retentionDays === null) return t("memory.storageSession");
  const vars = { days: String(memory.retentionDays) };
  return memory.storage === "firebase" ? t("memory.storageFirebase", vars) : t("memory.storageDisk", vars);
}

/** Profile prose is narrated in the selected language, not translated word-for-word by a model. */
function describeProfile(profile: UserProfile, lang: Language): string[] {
  const lines: string[] = [];
  if (lang === "hi") {
    if (profile.name) lines.push(`आपका नाम ${profile.name} है।`);
    if (profile.broughtYou) lines.push(`आप यहाँ इसलिए आए: ${profile.broughtYou}`);
    if (profile.stance) lines.push(`आप इसे ${profile.stance === "sceptic" ? "दर्शन" : profile.stance} की दृष्टि से पढ़ते हैं।`);
    if (profile.wants.length) lines.push(`आप ${profile.wants.join(", ")} चाहते हैं।`);
    if (profile.season) lines.push(`जीवन का आपका वर्तमान चरण: ${profile.season.replace(/-/g, " ")}।`);
    if (profile.duties.length) lines.push(`आप पर निर्भर लोग या भूमिकाएँ: ${profile.duties.join(", ")}।`);
    if (profile.familiarity) lines.push(`गीता से आपका परिचय: ${profile.familiarity}।`);
    if (profile.weighing) lines.push(`अभी आपके मन पर यह बात है: ${profile.weighing}`);
    return lines;
  }
  if (profile.name) lines.push(`You go by ${profile.name}.`);
  if (profile.broughtYou) lines.push(`You came here because: ${profile.broughtYou}`);
  if (profile.stance) lines.push(`You read this as ${profile.stance === "sceptic" ? "philosophy" : profile.stance}.`);
  if (profile.wants.length) lines.push(`You're hoping for ${profile.wants.join(", ")}.`);
  if (profile.season) lines.push(`You're in a season of ${profile.season.replace(/-/g, " ")}.`);
  if (profile.duties.length) lines.push(`People or roles depending on you: ${profile.duties.join(", ")}.`);
  if (profile.familiarity) lines.push(`Your history with the text: ${profile.familiarity}.`);
  if (profile.weighing) lines.push(`What's weighing on you: ${profile.weighing}`);
  return lines;
}
