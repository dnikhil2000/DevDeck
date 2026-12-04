import type { Settings } from '~~/shared/settings'

export function useDevDeckTheme() {
  const mode = useColorMode()

  async function setTheme(theme: Settings['theme']) {
    if (!import.meta.client) return
    const { getDatabase, readSettings, writeSettings } =
      await import('~/utils/database')
    const db = getDatabase()
    await db.transaction('rw', db.settings, async () => {
      await writeSettings({ ...(await readSettings(db)), theme }, db)
    })
    mode.preference = theme
  }

  const theme = computed(() => {
    const preference = mode.preference
    return preference === 'dark' || preference === 'light'
      ? preference
      : 'system'
  })

  return { theme, setTheme }
}
