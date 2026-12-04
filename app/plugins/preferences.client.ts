import { readSettings } from '~/utils/database'

export default defineNuxtPlugin({
  setup() {
    const mode = useColorMode()
    const toast = useToast()
    onNuxtReady(async () => {
      try {
        mode.preference = (await readSettings()).theme
      } catch {
        toast.add({ title: 'Browser storage is unavailable', color: 'warning' })
      }
    })
  },
})
