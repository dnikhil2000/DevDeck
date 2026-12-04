const storageKey = 'devdeck.overview.last-opened'
const historyKey = 'devdeck.overview.opened-history'

export function rememberOverviewItem(
  type: 'note' | 'request' | 'mock',
  id: string,
) {
  try {
    const key = type + ':' + id
    const history = [
      key,
      ...readOverviewHistory().filter((item) => item !== key),
    ].slice(0, 5)
    localStorage.setItem(historyKey, JSON.stringify(history))
  } catch {
    // Resume history is optional when browser storage is blocked.
  }
}

export function readOverviewHistory(): string[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(historyKey) ?? 'null',
    )
    if (Array.isArray(saved))
      return [
        ...new Set(
          saved.filter((item): item is string => typeof item === 'string'),
        ),
      ].slice(0, 5)
    const previous = localStorage.getItem(storageKey)
    return previous ? [previous] : []
  } catch {
    return []
  }
}
