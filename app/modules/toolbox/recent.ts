import { findTool } from './catalog'

const key = 'devdeck.toolbox.recent'

export function readRecentTools() {
  try {
    const values: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(values)
      ? [
          ...new Set(
            values.filter(
              (item): item is string =>
                typeof item === 'string' && Boolean(findTool(item)),
            ),
          ),
        ].slice(0, 5)
      : []
  } catch {
    return []
  }
}

export function rememberTool(slug: string) {
  try {
    localStorage.setItem(
      key,
      JSON.stringify(
        [slug, ...readRecentTools().filter((item) => item !== slug)].slice(
          0,
          5,
        ),
      ),
    )
  } catch {
    // History is optional when browser storage is unavailable.
  }
}
