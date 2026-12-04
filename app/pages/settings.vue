<script setup lang="ts">
useSeoMeta({ title: 'Settings', robots: 'noindex, nofollow' })
</script>

<template>
  <div class="max-w-3xl space-y-5">
    <p class="text-sm text-muted">
      Manage appearance, local data, and optional Google Drive sync.
    </p>
    <LazyWorkspaceSettings />
  </div>
</template>
