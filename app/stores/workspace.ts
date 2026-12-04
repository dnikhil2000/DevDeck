import { defineStore } from 'pinia'

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({ paletteOpen: false, mobileOpen: false }),
})
