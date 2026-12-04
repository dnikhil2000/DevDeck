<script setup lang="ts">
import NotesWorkspace from '~/modules/notes/NotesWorkspace.vue'
useSeoMeta({
  title: 'Notes',
  description: 'Write and organize notes in your browser.',
})
</script>
<template>
  <ClientOnly
    ><NotesWorkspace /><template #fallback
      ><p>Opening notes…</p></template
    ></ClientOnly
  >
</template>
