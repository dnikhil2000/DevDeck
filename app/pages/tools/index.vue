<script setup lang="ts">
import { toolCatalog, type ToolSlug } from '~/modules/toolbox/catalog'
import { readRecentTools } from '~/modules/toolbox/recent'
import {
  overviewPinsKey,
  readOverviewPins,
  writeOverviewPins,
} from '~/utils/overview-pins'
useSeoMeta({
  title: 'Toolbox',
  description:
    'Format, convert, test, and inspect developer data with browser-local tools.',
})

const categories = [
  'All tools',
  'Format & convert',
  'Inspect & compare',
  'Date & time',
  'Generate',
  'Code',
  'Documents',
] as const
type Category = (typeof categories)[number]
const categoryByTool: Record<ToolSlug, Exclude<Category, 'All tools'>> = {
  'web-code-runner': 'Code',
  'pdf-form-editor': 'Documents',
  'json-formatter': 'Format & convert',
  'jwt-decoder': 'Inspect & compare',
  base64: 'Format & convert',
  'regex-tester': 'Inspect & compare',
  'cron-explainer': 'Date & time',
  'timestamp-converter': 'Date & time',
  'url-encoder': 'Format & convert',
  'uuid-generator': 'Generate',
  'hash-generator': 'Generate',
  'text-diff': 'Inspect & compare',
}
const details: Record<ToolSlug, [string, string]> = {
  'pdf-form-editor': [
    'Add and edit interactive fields on existing or blank PDFs.',
    'acrobat prepare form fillable pdf document checkbox dropdown',
  ],
  'web-code-runner': [
    'Run HTML, CSS, and JavaScript in a live preview.',
    'frontend web editor compiler html css js sandbox',
  ],
  'json-formatter': [
    'Format, validate, or convert JSON to YAML and CSV.',
    'pretty print indentation json to csv json to yaml minify sort keys',
  ],
  'jwt-decoder': [
    'Sign, decode, and verify JWTs with HS256.',
    'jwt sign encode decode token signing claims authorization',
  ],
  base64: [
    'Encode and decode text or files.',
    'base64 image data uri url safe',
  ],
  'regex-tester': [
    'Test patterns, capture groups, and replacements.',
    'regex regexp regular expression match replace',
  ],
  'cron-explainer': [
    'Explain cron schedules and preview upcoming runs.',
    'cron job schedule crontab next run',
  ],
  'timestamp-converter': [
    'Convert Unix timestamps and ISO dates.',
    'unix time epoch milliseconds timezone date',
  ],
  'url-encoder': [
    'Encode or decode URL components.',
    'percent encoding uri query params url encode decode',
  ],
  'uuid-generator': [
    'Generate batches of UUID v4 IDs.',
    'guid uuid random identifier',
  ],
  'hash-generator': [
    'Hash text with SHA-1, SHA-256, or SHA-512.',
    'checksum digest sha1 sha256 sha512',
  ],
  'text-diff': [
    'Compare two texts as a unified diff.',
    'compare difference patch text changes',
  ],
}
const selected = ref<Category>('All tools')
const view = ref<'cards' | 'list'>('cards')
const pinKeys = ref<string[]>([])
const recentSlugs = ref<string[]>([])
const viewKey = 'devdeck.toolbox.view'
const favorites = computed(() =>
  pinKeys.value.flatMap(
    (key) => toolCatalog.find((tool) => key === 'tool:' + tool.slug) ?? [],
  ),
)
const recent = computed(() =>
  recentSlugs.value.flatMap(
    (slug) => toolCatalog.find((tool) => tool.slug === slug) ?? [],
  ),
)
function favorite(slug: ToolSlug) {
  return pinKeys.value.includes('tool:' + slug)
}
function toggleFavorite(slug: ToolSlug) {
  const key = 'tool:' + slug
  pinKeys.value = favorite(slug)
    ? pinKeys.value.filter((item) => item !== key)
    : [...pinKeys.value, key]
  writeOverviewPins(pinKeys.value)
}
function setView(value: 'cards' | 'list') {
  view.value = value
  try {
    localStorage.setItem(viewKey, value)
  } catch {
    /* optional preference */
  }
}
onMounted(() => {
  pinKeys.value = readOverviewPins()
  recentSlugs.value = readRecentTools()
  try {
    if (localStorage.getItem(viewKey) === 'list') view.value = 'list'
  } catch {
    /* use default view */
  }
})
useEventListener('storage', (event) => {
  if (event.key === overviewPinsKey || event.key === null)
    pinKeys.value = readOverviewPins()
})
const query = ref('')
const search = useTemplateRef<HTMLInputElement>('searchInput')
const matching = computed(() => {
  const terms = query.value.trim().toLowerCase().split(/\s+/).filter(Boolean)
  return toolCatalog.filter((tool) => {
    const category = categoryByTool[tool.slug]
    const text = [
      tool.title,
      tool.description,
      tool.input,
      category,
      ...details[tool.slug],
    ]
      .join(' ')
      .toLowerCase()
    return (
      (selected.value === 'All tools' || selected.value === category) &&
      terms.every((term) => text.includes(term))
    )
  })
})
function reset() {
  query.value = ''
  selected.value = 'All tools'
  search.value?.focus()
}
</script>
<template>
  <div class="mx-auto max-w-7xl space-y-4">
    <section
      aria-label="Find tools"
      class="tool-discovery workspace-panel space-y-3 rounded-[1rem] border p-3 sm:p-4"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <label
          class="flex min-w-0 flex-1 basis-40 items-center gap-2.5 rounded-[0.65rem] border border-default bg-default px-3.5 focus-within:outline-2 focus-within:outline-primary"
        >
          <UIcon
            name="i-lucide-search"
            class="size-4 shrink-0 text-muted"
            aria-hidden="true"
          />
          <input
            ref="searchInput"
            v-model="query"
            type="search"
            autocomplete="off"
            placeholder="Search tools…"
            aria-label="Search tools"
            class="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
        </label>
        <div
          role="group"
          aria-label="Tool display"
          class="flex gap-1 rounded-[0.65rem] border border-default bg-default p-1"
        >
          <UButton
            v-for="option in ['cards', 'list'] as const"
            :key="option"
            size="xs"
            color="neutral"
            :variant="view === option ? 'soft' : 'ghost'"
            :aria-pressed="view === option"
            class="capitalize"
            @click="setView(option)"
            >{{ option }}</UButton
          >
        </div>
      </div>
      <div
        class="flex flex-wrap items-center gap-2 border-t border-default pt-3"
      >
        <div
          class="flex flex-wrap gap-1"
          role="group"
          aria-label="Filter tools by category"
        >
          <UButton
            v-for="category in categories"
            :key="category"
            :color="selected === category ? 'primary' : 'neutral'"
            :variant="selected === category ? 'soft' : 'ghost'"
            :aria-pressed="selected === category"
            size="sm"
            @click="selected = category"
            >{{ category }}</UButton
          >
        </div>
        <p
          class="ml-auto rounded-md border border-default bg-default px-2 py-1 text-xs whitespace-nowrap text-muted"
          role="status"
        >
          {{ matching.length }} {{ matching.length === 1 ? 'tool' : 'tools' }}
        </p>
        <UButton
          v-if="query || selected !== 'All tools'"
          variant="ghost"
          color="neutral"
          size="xs"
          @click="reset"
          >Clear filters</UButton
        >
      </div>
    </section>
    <div
      v-if="favorites.length || recent.length"
      class="workspace-panel flex flex-wrap gap-x-5 gap-y-3 rounded-[0.9rem] border px-3 py-3"
    >
      <section
        v-for="group in [
          { label: 'Favorites', tools: favorites },
          { label: 'Recently used', tools: recent },
        ].filter((item) => item.tools.length)"
        :key="group.label"
        class="flex min-w-0 flex-wrap items-center gap-2"
        :aria-label="group.label"
      >
        <h2 class="shrink-0 text-xs font-semibold text-muted">
          {{ group.label }}
        </h2>
        <div class="flex flex-wrap gap-1.5">
          <UButton
            v-for="tool in group.tools"
            :key="tool.slug"
            :to="'/tools/' + tool.slug"
            :icon="tool.icon"
            size="xs"
            color="neutral"
            variant="outline"
            class="max-w-full min-w-0"
            ><span class="truncate">{{ tool.title }}</span></UButton
          >
        </div>
      </section>
    </div>
    <div
      v-if="matching.length"
      class="grid"
      :class="
        view === 'cards' ? 'gap-3 sm:grid-cols-2 xl:grid-cols-3' : 'gap-2'
      "
      aria-label="Tool results"
    >
      <article
        v-for="tool in matching"
        :key="tool.slug"
        class="workspace-panel tool-entry flex min-w-0 gap-1 rounded-[0.9rem] border"
        :class="
          view === 'cards' ? 'items-start p-3.5' : 'items-center px-3 py-1.5'
        "
        :data-category="categoryByTool[tool.slug]"
      >
        <NuxtLink
          :to="'/tools/' + tool.slug"
          class="tool-entry-link flex min-w-0 flex-1 gap-3 rounded-md p-1"
          :class="view === 'cards' ? 'items-start' : 'items-center'"
        >
          <span
            class="tool-symbol grid shrink-0 place-items-center rounded-[0.65rem]"
            :class="view === 'cards' ? 'size-10' : 'size-8'"
            ><UIcon :name="tool.icon" class="size-5" aria-hidden="true"
          /></span>
          <div class="min-w-0 flex-1">
            <h2 class="leading-snug font-semibold tracking-tight">
              {{ tool.title }}
            </h2>
            <p class="tool-category mt-1 text-xs">
              {{ categoryByTool[tool.slug] }}
            </p>
            <p
              v-if="view === 'cards'"
              class="mt-2 text-sm leading-relaxed text-muted"
            >
              {{ details[tool.slug][0] }}
            </p>
          </div>
          <UIcon
            name="i-lucide-arrow-right"
            class="tool-open-arrow mt-0.5 size-4 shrink-0"
            aria-hidden="true"
          />
        </NuxtLink>
        <UButton
          square
          size="sm"
          color="neutral"
          variant="ghost"
          :aria-label="
            (favorite(tool.slug) ? 'Unfavorite ' : 'Favorite ') + tool.title
          "
          :aria-pressed="favorite(tool.slug)"
          :title="
            favorite(tool.slug) ? 'Remove from favorites' : 'Add to favorites'
          "
          class="tool-favorite"
          :class="favorite(tool.slug) ? 'text-primary' : 'text-muted'"
          @click="toggleFavorite(tool.slug)"
          >{{ favorite(tool.slug) ? '★' : '☆' }}</UButton
        >
      </article>
    </div>
    <p
      v-else
      class="rounded-xl border border-dashed border-default px-5 py-10 text-center text-sm text-muted"
    >
      No tools match your search. Try a different term or clear the filters.
    </p>
  </div>
</template>

<style scoped>
.tool-discovery {
  background: linear-gradient(
    112deg,
    color-mix(in srgb, var(--ui-primary) 7%, var(--ui-bg)),
    var(--ui-bg) 70%
  );
}
.tool-entry {
  --category-color: var(--ui-primary);
  transition:
    border-color 150ms ease,
    background-color 150ms ease;
}
.tool-entry[data-category='Code'] {
  --category-color: var(--color-blue-600);
}
.tool-entry[data-category='Date & time'] {
  --category-color: var(--color-amber-600);
}
.tool-entry[data-category='Inspect & compare'] {
  --category-color: var(--color-violet-600);
}
.tool-entry[data-category='Generate'] {
  --category-color: var(--color-emerald-600);
}
:global(.dark) .tool-entry[data-category='Code'] {
  --category-color: var(--color-blue-400);
}
:global(.dark) .tool-entry[data-category='Date & time'] {
  --category-color: var(--color-amber-400);
}
:global(.dark) .tool-entry[data-category='Inspect & compare'] {
  --category-color: var(--color-violet-400);
}
:global(.dark) .tool-entry[data-category='Generate'] {
  --category-color: var(--color-emerald-400);
}
.tool-symbol {
  border: 1px solid color-mix(in srgb, var(--category-color) 20%, transparent);
  color: var(--category-color);
  background: color-mix(in srgb, var(--category-color) 12%, var(--ui-bg));
}
.tool-entry:hover {
  border-color: color-mix(in srgb, var(--category-color) 30%, var(--ui-border));
}
.tool-category {
  color: color-mix(in srgb, var(--category-color) 72%, var(--ui-text));
}
.tool-favorite {
  border: 1px solid var(--ui-border);
  font-size: 1rem;
  line-height: 1;
}
.tool-open-arrow {
  color: var(--ui-text-muted);
}
.tool-entry-link:is(:hover, :focus-visible) .tool-open-arrow {
  color: var(--category-color);
}
@media (prefers-reduced-motion: reduce) {
  .tool-entry {
    transition: none;
  }
}
</style>
