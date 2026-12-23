/** The app shell's own background, so the bar and the navbar read as one. */
export const STATUS_BAR_COLORS = { light: "#f3f4f6", dark: "#111722" } as const

/**
 * Keeps the phone's status bar on the theme picked inside the app. The tags in
 * nuxt.config only follow the phone's own theme, so choosing dark mode on a
 * light phone used to leave a pale strip above a dark navbar.
 *
 * Both media variants get the same colour: whichever one the phone matches,
 * the app's choice is what it finds.
 */
export const useStatusBarTheme = () => {
  const colorMode = useColorMode()
  const content = computed(
    () => STATUS_BAR_COLORS[colorMode.value === "dark" ? "dark" : "light"]
  )
  useHead({
    meta: [
      { name: "theme-color", media: "(prefers-color-scheme: light)", content },
      { name: "theme-color", media: "(prefers-color-scheme: dark)", content },
    ],
  })
}
