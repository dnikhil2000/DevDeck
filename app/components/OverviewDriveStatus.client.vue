<script setup lang="ts">
defineProps<{ embedded?: boolean }>()
const { $driveSync: drive } = useNuxtApp()
const {
  account,
  busy,
  configured,
  needsConfirmation,
  lastSync,
  conflicts,
  status,
  persistent,
  retryAfter,
} = drive
const online = ref(navigator.onLine)
const now = ref(Date.now())
useIntervalFn(() => (now.value = Date.now()), 5_000)
const retrySeconds = computed(() =>
  Math.max(0, Math.ceil((retryAfter.value - now.value) / 1000)),
)
const reconnect = computed(
  () => !account.value && /expired|sign in again/i.test(status.value),
)
const relativeFormat = new Intl.RelativeTimeFormat(undefined, {
  numeric: 'auto',
})
const relativeSync = computed(() => {
  if (!lastSync.value) return ''
  const seconds = Math.max(0, (now.value - lastSync.value) / 1000)
  if (seconds < 60) return relativeFormat.format(0, 'second')
  if (seconds < 3600)
    return relativeFormat.format(-Math.floor(seconds / 60), 'minute')
  if (seconds < 86400)
    return relativeFormat.format(-Math.floor(seconds / 3600), 'hour')
  return relativeFormat.format(-Math.floor(seconds / 86400), 'day')
})
useEventListener(window, 'online', () => (online.value = true))
useEventListener(window, 'offline', () => (online.value = false))
</script>

<template>
  <section
    :class="embedded ? 'p-3' : 'workspace-panel rounded-[1rem] border p-4'"
    aria-label="Google Drive sync"
  >
    <div class="flex items-start justify-between gap-2">
      <div>
        <h2 class="font-semibold tracking-tight">Google Drive</h2>
        <p class="mt-1 flex items-baseline gap-1.5 text-sm text-muted">
          <span
            aria-hidden="true"
            class="inline-block size-1.5 shrink-0 rounded-full"
            :class="
              !online || retryAfter || needsConfirmation || conflicts.length
                ? 'bg-warning'
                : account
                  ? 'bg-success'
                  : 'bg-accented'
            "
          />
          <span>
            {{
              !online
                ? 'Offline'
                : needsConfirmation
                  ? 'Review the first sync in Settings.'
                  : !configured
                    ? 'Sync is unavailable.'
                    : !account
                      ? busy
                        ? 'Checking connection…'
                        : 'Drive disconnected'
                      : conflicts.length
                        ? 'Review sync conflicts in Settings.'
                        : busy
                          ? 'Syncing…'
                          : retryAfter
                            ? 'Sync needs attention'
                            : 'Connected'
            }}
          </span>
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap justify-end gap-1">
        <UButton
          v-if="account && !needsConfirmation"
          size="xs"
          color="neutral"
          variant="outline"
          :disabled="!online || busy"
          @click="drive.sync()"
          >{{ retryAfter ? 'Retry now' : 'Sync now' }}</UButton
        >
        <UButton
          v-else-if="reconnect && persistent"
          size="xs"
          color="neutral"
          variant="outline"
          :disabled="!online || busy"
          @click="drive.connect()"
          >Reconnect</UButton
        >
        <UButton
          v-else-if="embedded && persistent && configured && !account && !busy"
          size="xs"
          color="neutral"
          variant="outline"
          :disabled="!online"
          @click="drive.connect()"
          >Sign in</UButton
        >
        <UButton to="/settings" size="xs" color="neutral" variant="ghost">
          {{
            reconnect && !persistent
              ? 'Reconnect'
              : configured &&
                  !account &&
                  !busy &&
                  !reconnect &&
                  !(embedded && persistent)
                ? 'Connect'
                : 'Settings'
          }}
        </UButton>
      </div>
    </div>
    <p v-if="lastSync" class="mt-2 text-xs text-muted">
      Synced
      <time
        :datetime="new Date(lastSync).toISOString()"
        :title="new Date(lastSync).toLocaleString()"
        >{{ relativeSync }}</time
      >
    </p>
    <p v-if="account && retryAfter && !busy" class="mt-2 text-xs text-muted">
      {{
        !online
          ? 'DevDeck will retry when you’re back online.'
          : retrySeconds > 0
            ? 'Automatic retry in about ' +
              retrySeconds +
              ' seconds while DevDeck is active.'
            : 'DevDeck will retry shortly while this tab is active.'
      }}
    </p>
    <p
      v-if="
        (account || reconnect) &&
        !needsConfirmation &&
        !busy &&
        !conflicts.length &&
        status &&
        status !== 'Workspace is synced.'
      "
      class="mt-2 text-xs text-muted"
    >
      {{ status }}
    </p>
  </section>
</template>
