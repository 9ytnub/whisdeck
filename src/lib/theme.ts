export type Theme = "system" | "light" | "dark";
/** Page background per scheme. Same values as --bg in globals.css; the browser bar needs them as plain colours. */
export const PAGE = { light: "#e9ecf3", dark: "#111726" };

/** Runs before the first paint so a chosen theme never flashes. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem("deck:theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export const themeNow = (): Theme => (document.documentElement.dataset.theme as Theme | undefined) ?? "system";

export function applyTheme(theme: Theme) {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  try { localStorage.setItem("deck:theme", theme); } catch { /* storage blocked: lasts until reload */ }
  syncBrowserBar();
}

export function syncBrowserBar() {
  const theme = themeNow();
  for (const scheme of ["light", "dark"] as const)
    document.querySelector(`meta[name="theme-color"][media*="${scheme}"]`)?.setAttribute("content", PAGE[theme === "system" ? scheme : theme]);
}
