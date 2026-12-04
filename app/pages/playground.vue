<script setup lang="ts">
useSeoMeta({ title: 'API Playground', robots: 'noindex, nofollow' })
const Playground = defineAsyncComponent(
  () => import('~/modules/playground/ApiPlayground.vue'),
)
</script>
<template><Playground /></template>
