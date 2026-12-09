<script setup lang="ts">
import { cleanNoteImages } from '~/modules/notes/storage'
import DriveSyncSettings from '~/modules/drive/DriveSyncSettings.vue'
import {
  defaultSettings,
  settingsSchema,
  type Settings,
} from '~~/shared/settings'

import {
  clearData,
  getDatabase,
  getTemporarySettings,
  setTemporarySettings,
  exportData,
  importData,
  openDatabase,
  readSettings,
  writeSettings,
} from '~/utils/database'

const imageCleanup = ref('')
async function cleanImages() {
  try {
    const count = await cleanNoteImages()
    imageCleanup.value = count
      ? `Removed ${count} unused images.`
      : 'No unused images found.'
  } catch {
    imageCleanup.value = 'Could not clean up images in browser storage.'
  }
}
const storageErrorDetail = ref('')

const key = 'devdeck-settings-import'
const state = ref<Settings>({ ...defaultSettings })
const ready = ref(false)
const pending = ref(false)
const clearOpen = ref(false)
const usage = ref<number>()
const storageError = ref('')
const color = useColorMode()
const { $driveSync } = useNuxtApp()
const toast = useToast()
const fileInput = useTemplateRef<HTMLInputElement>('fileInput')
const themeOptions = [
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
  { label: 'Dark', value: 'dark' },
]
const tabOptions = [2, 3, 4, 5, 6, 7, 8]

async function refreshUsage() {
  try {
    usage.value = (await navigator.storage?.estimate())?.usage
  } catch {
    usage.value = undefined
  }
}

async function loadSettings() {
  storageError.value = ''
  storageErrorDetail.value = ''
  try {
    const db = await openDatabase()
    state.value = await readSettings(db)
    await refreshUsage()
  } catch (error) {
    console.error('DevDeck storage failed to open:', error)
    storageErrorDetail.value =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error)
    state.value = getTemporarySettings()
    storageError.value =
      'Preferences are available for this tab. Browser storage could not be opened, so changes and backups cannot be saved.'
  } finally {
    ready.value = true
  }
}
function refreshSyncedSettings() {
  void loadSettings()
}
onMounted(() => {
  void loadSettings()
  window.addEventListener('devdeck:drive-applied', refreshSyncedSettings)
})
onBeforeUnmount(() => {
  window.removeEventListener('devdeck:drive-applied', refreshSyncedSettings)
})

async function perform(action: () => Promise<void>, success: string) {
  if (pending.value || !ready.value) return
  pending.value = true
  try {
    await action()
    await refreshUsage()
    toast.add({ title: success, color: 'success' })
  } catch (error) {
    toast.add({
      title: 'Action failed',
      description: error instanceof Error ? error.message : 'Try again.',
      color: 'error',
    })
  } finally {
    pending.value = false
  }
}

async function save(event: { data: Settings }) {
  await perform(
    async () => {
      if (storageError.value) setTemporarySettings(event.data)
      else await writeSettings(event.data)
      color.preference = event.data.theme
    },
    storageError.value
      ? 'Preferences applied for this tab'
      : 'Settings saved',
  )
}

async function download() {
  await perform(async () => {
    const blob = new Blob([JSON.stringify(await exportData(), null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'devdeck-backup.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }, 'Backup downloaded')
}

async function restore(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await perform(async () => {
    state.value = await importData(JSON.parse(await file.text()))
    color.preference = state.value.theme
  }, 'Backup imported')
}

async function clear() {
  await perform(async () => {
    const db = getDatabase()
    if (!(await $driveSync.disconnect())) return
    state.value = await clearData(db)
    color.preference = state.value.theme
    clearOpen.value = false
  }, 'Workspace data cleared')
}

watch(
  () => color.preference,
  (preference) => {
    if (
      preference === 'system' ||
      preference === 'light' ||
      preference === 'dark'
    )
      state.value.theme = preference
  },
)
</script>

<template>
  <p v-if="!ready" role="status" class="text-muted">Loading settings…</p>
  <div v-else class="space-y-6">
    <DriveSyncSettings />
    <UCard class="workspace-panel">
      <template #header><h2 class="font-semibold">Note images</h2></template>
      <UButton
        color="neutral"
        variant="outline"
        :disabled="Boolean(storageError)"
        @click="cleanImages"
        >Clean up unused images</UButton
      >
      <p v-if="imageCleanup" class="mt-2 text-sm text-muted" role="status">
        {{ imageCleanup }}
      </p>
    </UCard>
    <UAlert
      v-if="storageError"
      color="warning"
      title="Settings are temporary"
      :description="
        storageErrorDetail
          ? `${storageError} (${storageErrorDetail})`
          : storageError
      "
    >
      <template #actions
        ><UButton color="neutral" variant="outline" @click="loadSettings"
          >Retry storage</UButton
        ></template
      >
    </UAlert>
    <UCard class="workspace-panel">
      <template #header><h2 class="font-semibold">Preferences</h2></template>
      <UForm
        :schema="settingsSchema"
        :state="state"
        class="space-y-5"
        @submit="save"
      >
        <UFormField label="Theme" name="theme">
          <USelect v-model="state.theme" :items="themeOptions" />
        </UFormField>
        <div class="flex flex-wrap gap-5">
          <UFormField label="Editor font size (px)" name="fontSize">
            <UInputNumber v-model="state.fontSize" :min="12" :max="24" />
          </UFormField>
          <UFormField label="Editor tab size" name="tabSize">
            <USelect v-model="state.tabSize" :items="tabOptions" />
          </UFormField>
        </div>
        <USwitch
          v-model="state.wordWrap"
          label="Wrap long lines in editors"
        />
        <UFormField
          label="Custom proxy URL"
          name="proxyUrl"
          help="Used by the API Playground when proxy support is available."
        >
          <UInput
            v-model.trim="state.proxyUrl"
            type="url"
            placeholder="https://proxy.example.com/"
            class="w-full"
          />
        </UFormField>
        <UButton type="submit" :loading="pending">Save preferences</UButton>
      </UForm>
    </UCard>
    <UCard class="workspace-panel">
      <template #header><h2 class="font-semibold">Browser data</h2></template>
      <p class="mb-4 text-sm text-muted">
        Estimated site storage
        {{
          usage === undefined
            ? 'unavailable'
            : new Intl.NumberFormat(undefined, {
                style: 'unit',
                unit: 'kilobyte',
                maximumFractionDigits: 1,
              }).format(usage / 1000)
        }}. Importing a backup replaces the saved data included in that
        backup.
      </p>
      <div class="flex flex-wrap gap-3">
        <UButton
          variant="outline"
          color="neutral"
          icon="i-lucide-download"
          :disabled="pending || !!storageError"
          @click="download"
          >Export backup</UButton
        >
        <UButton
          variant="outline"
          color="neutral"
          icon="i-lucide-upload"
          :disabled="pending || !!storageError"
          @click="fileInput?.click()"
          >Import backup</UButton
        >
        <input
          :id="key"
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          hidden
          @change="restore"
        />
        <UModal
          v-model:open="clearOpen"
          title="Clear workspace data?"
          description="This removes saved preferences, Toolbox data, API requests, and mock projects from this browser. Export a backup first if you want to restore them later."
        >
          <UButton
            variant="outline"
            color="error"
            icon="i-lucide-trash-2"
            :disabled="pending || !!storageError"
            >Clear workspace data</UButton
          >
          <template #footer>
            <UButton
              variant="outline"
              color="neutral"
              :disabled="pending"
              @click="clearOpen = false"
              >Cancel</UButton
            >
            <UButton color="error" :loading="pending" @click="clear"
              >Clear data</UButton
            >
          </template>
        </UModal>
      </div>
    </UCard>
  </div>
</template>
