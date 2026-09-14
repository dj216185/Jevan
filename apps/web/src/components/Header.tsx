import { useEffect, useRef, useState } from "react";
import { BookOpenText, List, MagnifyingGlass, X } from "@phosphor-icons/react";
import { useJevan } from "../lib/store.js";
import { useTheme } from "../hooks/useTheme.js";
import { useT } from "../i18n/index.js";
import { ShareButton } from "./ShareButton.js";
import { navigateTo } from "../lib/navigate.js";
import { LanguagePicker } from "./LanguagePicker.js";

function openAdvice(): void {
  window.open("/advice", "_blank", "noopener");
}

function openAccount(): void {
  navigateTo("/account");
}

export function Header(): JSX.Element {
  const setNavOpen = useJevan((s) => s.setNavOpen);
  const setPaletteOpen = useJevan((s) => s.setPaletteOpen);
  const setMemoryOpen = useJevan((s) => s.setMemoryOpen);
  const toggleDebug = useJevan((s) => s.toggleDebug);
  const authUser = useJevan((s) => s.authUser);
  const name = useJevan((s) => s.profile.name);
  const { theme, toggle: toggleTheme } = useTheme();
  const t = useT();
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!overflowOpen) return;
    document.body.setAttribute("data-header-menu-open", "true");
    const dismiss = (event: MouseEvent): void => {
      if (!overflowRef.current?.contains(event.target as Node)) setOverflowOpen(false);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setOverflowOpen(false);
    };
    document.addEventListener("mousedown", dismiss);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.removeAttribute("data-header-menu-open");
      document.removeEventListener("mousedown", dismiss);
      document.removeEventListener("keydown", onKey);
    };
  }, [overflowOpen]);

  const btn = "inline-flex min-h-11 items-center rounded-lg px-3 text-sm text-[rgb(var(--ink-muted))] transition-colors hover:bg-[rgb(var(--surface-sunken))] hover:text-[rgb(var(--ink))]";
  const menuBtn = "inline-flex min-h-11 items-center rounded-lg px-3 text-sm font-medium text-[rgb(var(--ink))] transition-colors hover:bg-[rgb(var(--surface-sunken))]";
  const iconBtn = "inline-flex size-11 items-center justify-center rounded-lg text-[rgb(var(--ink-muted))] transition-colors hover:bg-[rgb(var(--surface-sunken))] hover:text-[rgb(var(--ink))]";
  const accountLabel = authUser !== null && authUser.name !== "" ? authUser.name : authUser?.email ?? t("account.signIn");

  return (
    <header className={`sticky top-0 transition-[background-color,z-index] duration-150 border-b border-[rgb(var(--rule))] ${overflowOpen ? "z-50 bg-[rgb(var(--surface))]" : "z-30 bg-[rgb(var(--surface)/0.96)] backdrop-blur-md"}`}>
      {overflowOpen ? (
        <div
          className="menu-screen-backdrop fixed inset-0 z-30"
          onClick={() => setOverflowOpen(false)}
          aria-hidden="true"
        />
      ) : null}
      <div className="relative z-40 mx-auto flex h-16 max-w-[76rem] items-center gap-2 px-3 sm:px-5">
        <h1 className="shrink-0 font-serif text-xl tracking-[-0.02em]">{t("brand.name")}</h1>
        <p className="ml-2 hidden flex-1 truncate text-sm text-[rgb(var(--ink-faint))] md:block">
          {name.length > 0 ? t("header.readingWith", { name }) : t("header.tagline")}
        </p>

        <nav className="ml-auto flex items-center" aria-label={t("header.moreOptions")}>
          <button type="button" className={`${iconBtn} sm:hidden`} onClick={() => setNavOpen(true)} aria-label={t("header.chapters")}>
            <BookOpenText size={21} aria-hidden="true" />
          </button>
          <button type="button" className={`${iconBtn} sm:hidden`} onClick={() => setPaletteOpen(true)} aria-label={t("header.findVerse")} aria-keyshortcuts="Meta+K Control+K">
            <MagnifyingGlass size={21} aria-hidden="true" />
          </button>

          <div className="hidden items-center sm:flex">
            <button type="button" className={btn} onClick={() => setNavOpen(true)}>{t("header.chapters")}</button>
            <button type="button" className={btn} onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Meta+K Control+K">{t("header.findVerse")}</button>
            <button type="button" className={`${btn} hidden lg:inline-flex`} onClick={openAdvice}>{t("header.advice")}</button>
            <button type="button" className={`${btn} hidden lg:inline-flex`} onClick={() => setMemoryOpen(true)}>{t("header.memory")}</button>
            <span className="hidden lg:inline-flex"><ShareButton /></span>
            <button type="button" className={btn} onClick={openAccount} aria-label={t("account.title")}>{accountLabel}</button>
            <LanguagePicker compact />
            <button type="button" className={`${btn} hidden xl:inline-flex`} onClick={toggleTheme} aria-label={t("header.switchTheme", { mode: theme === "dark" ? "light" : "dark" })}>{theme === "dark" ? t("header.lightMode") : t("header.darkMode")}</button>
          </div>

          <div className="relative" ref={overflowRef}>
            <button type="button" className={iconBtn} aria-expanded={overflowOpen} aria-haspopup="menu" aria-label={t("header.moreOptions")} onClick={() => setOverflowOpen((value) => !value)}>
              {overflowOpen ? <X size={21} aria-hidden="true" /> : <List size={22} aria-hidden="true" />}
            </button>
            {overflowOpen ? (
              <div role="menu" className="header-overflow-menu absolute right-0 top-full z-50 mt-2 flex w-[min(18rem,calc(100vw-1.5rem))] origin-top-right flex-col rounded-2xl border border-[rgb(var(--rule-strong))] bg-[rgb(var(--surface-raised))] p-2.5 shadow-2xl animate-[menu-in_180ms_var(--ease-out)_both]">
                <button type="button" role="menuitem" className={menuBtn} onClick={() => { setOverflowOpen(false); openAdvice(); }}>{t("header.advice")}</button>
                <button type="button" role="menuitem" className={menuBtn} onClick={() => { setOverflowOpen(false); setMemoryOpen(true); }}>{t("header.memory")}</button>
                <span className="min-h-11 px-1" role="menuitem"><ShareButton /></span>
                <button type="button" role="menuitem" className={menuBtn} onClick={() => { setOverflowOpen(false); openAccount(); }}>{accountLabel}</button>
                <div className="px-2 py-1"><LanguagePicker /></div>
                <button type="button" role="menuitem" className={menuBtn} onClick={() => { setOverflowOpen(false); toggleTheme(); }}>{theme === "dark" ? t("header.lightMode") : t("header.darkMode")}</button>
                <button type="button" role="menuitem" className={menuBtn} onClick={() => { setOverflowOpen(false); toggleDebug(); }}>{t("header.debug")}</button>
              </div>
            ) : null}
          </div>
        </nav>
      </div>
    </header>
  );
}
