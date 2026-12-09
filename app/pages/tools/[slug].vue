<script setup lang="ts">
import { findTool } from '~/modules/toolbox/catalog'
import { rememberTool } from '~/modules/toolbox/recent'

const route = useRoute()
const tool = computed(() => findTool(String(route.params.slug)))
if (!tool.value)
  throw createError({
    statusCode: 404,
    statusMessage: 'Tool not found',
    fatal: true,
  })
definePageMeta({ key: (route) => route.path })
onMounted(() => {
  if (tool.value) rememberTool(tool.value.slug)
})
const Workspace = defineAsyncComponent(
  () => import('~/modules/toolbox/components/ToolWorkspace.vue'),
)
const PdfFormEditor = defineAsyncComponent(
  () => import('~/modules/toolbox/components/PdfFormEditor.vue'),
)
const hasSocialImage = computed(
  () =>
    tool.value &&
    !['web-code-runner', 'pdf-form-editor'].includes(tool.value.slug),
)
const WebCodeRunner = defineAsyncComponent(
  () => import('~/modules/toolbox/components/WebCodeRunner.vue'),
)
const { url } = useSiteConfig()
useSeoMeta({
  title: () => tool.value?.title,
  description: () => tool.value?.description,
  ogTitle: () => tool.value?.title + ' · DevDeck',
  ogDescription: () => tool.value?.description,
  ogImage: () =>
    hasSocialImage.value && tool.value
      ? url
        ? new URL('/og/' + tool.value.slug + '.png', url).href
        : '/og/' + tool.value.slug + '.png'
      : undefined,
  ogImageWidth: 1200,
  ogImageHeight: 630,
  twitterCard: () => (hasSocialImage.value ? 'summary_large_image' : 'summary'),
})
</script>
<template>
  <article
    v-if="tool"
    :class="tool.slug === 'web-code-runner' ? 'space-y-3' : 'space-y-7'"
  >
    <header v-if="hasSocialImage" class="space-y-2">
      <NuxtLink
        to="/tools"
        class="text-sm font-medium text-primary hover:underline"
        >Toolbox</NuxtLink
      >
      <h1 class="text-4xl font-bold tracking-tight">{{ tool.title }}</h1>
      <p class="text-muted">{{ tool.description }}</p>
    </header>
    <ClientOnly>
      <WebCodeRunner v-if="tool.slug === 'web-code-runner'" />
      <PdfFormEditor v-else-if="tool.slug === 'pdf-form-editor'" />
      <Workspace
        v-else
        :slug="tool.slug"
        :label="tool.input"
        :sample="tool.sample"
      />
      <template #fallback
        ><p role="status" class="text-muted">Loading tool…</p></template
      >
    </ClientOnly>
    <details v-if="tool.slug === 'web-code-runner'" class="text-xs text-muted">
      <summary class="cursor-pointer">{{ tool.question }}</summary>
      <p class="mt-1">{{ tool.answer }}</p>
    </details>
    <section
      v-else-if="tool.slug !== 'pdf-form-editor'"
      aria-labelledby="tool-faq"
      class="max-w-2xl space-y-2 border-t border-default pt-5"
    >
      <h2 id="tool-faq" class="text-lg font-semibold">
        Frequently asked questions
      </h2>
      <h3 class="font-medium">{{ tool.question }}</h3>
      <p class="text-muted">{{ tool.answer }}</p>
    </section>
  </article>
</template>
