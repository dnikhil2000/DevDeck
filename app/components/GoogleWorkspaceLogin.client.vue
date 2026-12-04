<script setup lang="ts">
const { $driveSync } = useNuxtApp()
const {
  configured,
  persistent,
  account,
  busy,
  needsConfirmation,
  conflicts,
  retryAfter,
  status,
} = $driveSync
const attention = computed(
  () =>
    needsConfirmation.value ||
    conflicts.value.length > 0 ||
    retryAfter.value > 0 ||
    !account.value,
)
const label = computed(() => {
  if (needsConfirmation.value) return 'Finish Drive setup'
  if (conflicts.value.length) return 'Review Drive conflicts'
  if (retryAfter.value && !busy.value) return 'Drive sync needs attention'
  if (account.value) return busy.value ? 'Drive syncing…' : 'Drive connected'
  if (busy.value) return 'Checking Drive…'
  if (/expired|sign in again/i.test(status.value)) return 'Reconnect Drive'
  return persistent.value ? 'Sign in with Google' : 'Drive disconnected'
})
</script>

<template>
  <UPopover v-if="configured" :content="{ align: 'end' }">
    <UButton
      color="neutral"
      variant="ghost"
      class="topbar-control"
      :icon="account ? 'i-lucide-cloud' : 'i-lucide-cloud-off'"
      :aria-label="label"
      :title="label"
    >
      <span
        aria-hidden="true"
        class="size-1.5 shrink-0 rounded-full"
        :class="attention ? 'bg-warning' : busy ? 'bg-primary' : 'bg-success'"
      />
      <span v-if="attention && !busy" class="hidden text-xs xl:inline">{{
        label
      }}</span>
    </UButton>
    <template #content>
      <div class="w-[min(22rem,calc(100vw-2rem))]">
        <OverviewDriveStatus embedded />
      </div>
    </template>
  </UPopover>
</template>
