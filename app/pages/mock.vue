<script setup lang="ts">
const Workspace = defineAsyncComponent(
  () => import('~/modules/mock/MockWorkspace.vue'),
)
useSeoMeta({ title: 'Mock API', robots: 'noindex, nofollow' })
</script>
<template>
  <ClientOnly
    ><Workspace /><template #fallback><h1>Mock API</h1></template></ClientOnly
  >
</template>
