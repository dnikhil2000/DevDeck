<script setup lang="ts">
import { exportSyncData } from './data'
const { $driveSync: drive } = useNuxtApp()
const {
  available,
  account,
  status,
  busy,
  lastSync,
  conflicts,
  needsConfirmation,
  configured,
  persistent,
} = drive
const approved = ref(false)
const online = ref(navigator.onLine)
const exporting = ref(false)
const exportError = ref('')
useEventListener(window, 'online', () => {
  online.value = true
})
useEventListener(window, 'offline', () => {
  online.value = false
})
watch(account, () => {
  approved.value = false
})
function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = name
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function downloadConflicts() {
  download(
    new Blob([JSON.stringify(conflicts.value, null, 2)], {
      type: 'application/json',
    }),
    'devdeck-drive-conflicts.json',
  )
}
async function exportWorkspace() {
  if (exporting.value) return
  exporting.value = true
  exportError.value = ''
  try {
    download(await exportSyncData(), 'devdeck-drive-export.json')
  } catch {
    exportError.value = 'Could not export the local workspace.'
  } finally {
    exporting.value = false
  }
}
</script>
<template>
  <UCard class="workspace-panel">
    <template #header
      ><h2 class="font-semibold">Google Drive sync</h2></template
    >
    <div class="space-y-3 text-sm">
      <p v-if="!configured" class="text-muted">
        This deployment has not configured Google Drive sync. Workspace data is
        stored in this browser.
      </p>
      <template v-else>
        <p>
          Sync notes, images, mock projects, saved request metadata, and
          preferences with your personal Google Drive. Request secrets,
          environment values, request bodies, and Toolbox inputs stay in this
          browser.
        </p>
        <p v-if="account">
          Connected to <strong>{{ account }}</strong>
        </p>
        <p v-if="!online" class="text-warning">
          You are offline. Continue working locally.
        </p>
        <p v-if="status" role="status">{{ status }}</p>
        <p v-if="lastSync" class="text-muted">
          Last synced {{ new Date(lastSync).toLocaleString() }}
        </p>
        <UCheckbox
          v-if="needsConfirmation"
          v-model="approved"
          label="Merge this device with the selected Google Drive."
        />
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="!available"
            :loading="busy"
            :disabled="!online"
            @click="drive.prepare"
            >Set up Google Drive</UButton
          >
          <UButton
            v-else-if="!account"
            :loading="busy"
            :disabled="!online"
            @click="drive.connect"
            >{{
              persistent ? 'Sign in with Google' : 'Connect Google Drive'
            }}</UButton
          >
          <UButton
            v-else-if="needsConfirmation"
            :loading="busy"
            :disabled="!approved || !online"
            @click="drive.confirm"
            >Enable sync</UButton
          >
          <UButton
            v-else
            :loading="busy"
            :disabled="!online"
            @click="drive.sync"
            >Sync now</UButton
          >
          <UButton
            v-if="account || (persistent && status.includes('sign out again'))"
            color="neutral"
            variant="outline"
            @click="drive.disconnect"
            >{{ persistent ? 'Sign out' : 'Disconnect this session' }}</UButton
          >
          <UButton
            v-if="conflicts.length"
            color="warning"
            variant="outline"
            @click="downloadConflicts"
            >Download conflict versions</UButton
          >
        </div>
      </template>
      <UButton
        color="neutral"
        variant="outline"
        :loading="exporting"
        @click="exportWorkspace"
        >Export sync data</UButton
      >
      <p v-if="exportError" role="alert" class="text-error">
        {{ exportError }}
      </p>
    </div>
  </UCard>
</template>
