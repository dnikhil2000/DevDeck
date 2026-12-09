<script setup lang="ts">
const { $driveSync } = useNuxtApp()
const { configured, account, busy, conflicts, retryAfter } = $driveSync
const attention = computed(
  () => conflicts.value.length > 0 || retryAfter.value > 0 || !account.value,
)
const label = computed(() => {
  if (conflicts.value.length) return 'Review Drive conflicts'
  if (retryAfter.value && !busy.value) return 'Drive sync needs attention'
  if (account.value) return busy.value ? 'Drive syncing…' : 'Drive connected'
  return 'Connect Google Drive'
})
</script>

<template>
  <UButton
    v-if="configured && !account"
    to="/login"
    color="neutral"
    variant="ghost"
    class="topbar-control"
    icon="i-lucide-cloud-off"
    aria-label="Connect Google Drive"
    title="Connect Google Drive"
  >
    <span class="hidden text-xs xl:inline">Connect Google Drive</span>
  </UButton>
  <UPopover v-else-if="account" :content="{ align: 'end' }">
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
