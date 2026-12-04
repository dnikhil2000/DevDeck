export const overviewPinsKey = 'devdeck.overview.shortcuts'
export const overviewPinsEvent = 'devdeck:overview-pins'
export function writeOverviewPins(pins: string[]) {
  try {
    localStorage.setItem(overviewPinsKey, JSON.stringify(pins))
  } catch {
    // Pins remain available in the current workspace.
  }
  window.dispatchEvent(new CustomEvent(overviewPinsEvent, { detail: pins }))
}

export function readOverviewPins(): string[] {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(overviewPinsKey) ?? '[]',
    )
    return Array.isArray(saved)
      ? [
          ...new Set(
            saved.filter((key): key is string => typeof key === 'string'),
          ),
        ]
      : []
  } catch {
    return []
  }
}
