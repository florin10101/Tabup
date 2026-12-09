export type WelcomeTheme = "dark" | "light"

export const WELCOME_THEME_COOKIE = "tabup-welcome-theme"
export const DEFAULT_WELCOME_THEME: WelcomeTheme = "dark"

export function parseWelcomeTheme(value: string | undefined): WelcomeTheme {
  return value === "light" || value === "dark" ? value : DEFAULT_WELCOME_THEME
}
