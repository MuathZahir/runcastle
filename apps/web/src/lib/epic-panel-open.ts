import { useCallback, useState } from 'react'

/**
 * Whether the side panel is open on an epic's page when you arrive
 * (an-epic-s-page-lists-its-features decision 5): open until the human closes
 * it, kept in this browser for every epic. Only "closed" is stored.
 */
export const EPIC_PANEL_OPEN_KEY = 'runcastle.epic.panelOpen'

export function useEpicPanelOpen(): [boolean, (open: boolean) => void] {
  const [open, setState] = useState(() => {
    try {
      return localStorage.getItem(EPIC_PANEL_OPEN_KEY) !== '0'
    } catch {
      return true // storage unavailable (private mode)
    }
  })
  const setOpen = useCallback((next: boolean) => {
    setState(next)
    try {
      if (next) localStorage.removeItem(EPIC_PANEL_OPEN_KEY)
      else localStorage.setItem(EPIC_PANEL_OPEN_KEY, '0')
    } catch {
      // storage unavailable: the choice still holds in this session
    }
  }, [])
  return [open, setOpen]
}
