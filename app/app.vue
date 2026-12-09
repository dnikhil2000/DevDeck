<script setup lang="ts">
const workspace = useState('devdeck-workspace', () => 'browser')
const route = useRoute()

useHead({
  htmlAttrs: { lang: 'en' },
  titleTemplate: (title) => (title ? `${title} · DevDeck` : 'DevDeck'),
  link: [
    { rel: 'icon', type: 'image/png', href: '/icon-192.png' },
    { rel: 'icon', type: 'image/svg+xml', href: '/devdeck-mark.svg' },
    { rel: 'apple-touch-icon', href: '/icon-192.png' },
    ...(!import.meta.dev
      ? [{ rel: 'manifest' as const, href: '/manifest.webmanifest' }]
      : []),
  ],
})
useSeoMeta({ ogSiteName: 'DevDeck', themeColor: '#111823' })
</script>

<template>
  <UApp>
    <NuxtLayout :key="route.path === '/login' ? 'login' : workspace"
      ><NuxtPage
    /></NuxtLayout>
  </UApp>
</template>
