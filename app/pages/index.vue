<script setup lang="ts">
import type { RouteLocationRaw } from 'vue-router'
import type { CommandPaletteGroup } from '@nuxt/ui'
import { toolCatalog } from '~/modules/toolbox/catalog'
import { readOverviewHistory } from '~/utils/overview-activity'
import { readOverviewPins, writeOverviewPins } from '~/utils/overview-pins'

useSeoMeta({
  title: 'Developer workspace',
  description:
    'A browser-local workspace for developer utilities, API requests, mock data, and notes.',
  ogTitle: 'DevDeck',
  ogImage: '/icon-512.png',
})

const modules = workspaceLinks.slice(1, 5)
const actions = [
  { label: 'New note', path: '/notes', icon: 'i-lucide-file-plus' },
  { label: 'New API request', path: '/playground', icon: 'i-lucide-send' },
  { label: 'New mock project', path: '/mock', icon: 'i-lucide-database' },
]
const filters = [
  { label: 'All', type: '' },
  { label: 'Notes', type: 'Note' },
  { label: 'API requests', type: 'API request' },
  { label: 'Mock projects', type: 'Mock project' },
] as const
type Shortcut = {
  key: string
  title: string
  icon: string
  to: RouteLocationRaw
  type: string
}
type Activity = Shortcut & { at?: number; detail?: string }
const notes = shallowRef<Activity[]>([])
const activity = shallowRef<Activity[]>([])
const activityFilter = ref<(typeof filters)[number]['type']>('')
const openedKeys = ref<string[]>([])
const opened = computed(() =>
  openedKeys.value.flatMap(
    (key) => activity.value.find((item) => item.key === key) ?? [],
  ),
)
const resume = computed(() => opened.value[0])
const searchOpen = ref(false)
const searchTerm = ref('')
const filteredActivity = computed(() => {
  const items = activity.value.filter(
    (item) => !activityFilter.value || item.type === activityFilter.value,
  )
  if (activityFilter.value) return items.slice(0, 9)
  const counts = new Map<string, number>()
  return items.filter((item) => {
    const count = (counts.get(item.type) ?? 0) + 1
    counts.set(item.type, count)
    return count <= 3
  })
})
const status = ref<'loading' | 'ready' | 'unavailable'>('loading')
const pins = ref<string[]>([])
const editPins = ref(false)
const route = useRoute()
const router = useRouter()
const pinSearch = ref('')
const candidates = computed<Shortcut[]>(() => [
  ...toolCatalog.map((tool) => ({
    key: 'tool:' + tool.slug,
    title: tool.title,
    icon: tool.icon,
    to: '/tools/' + tool.slug,
    type: 'Tool',
  })),
  ...notes.value,
])
const searchGroups = computed<CommandPaletteGroup[]>(() => {
  const asItem = (item: Shortcut) => ({
    id: item.key,
    label: item.title,
    icon: item.icon,
    suffix: item.type,
    to: item.to,
    onSelect: () => {
      searchOpen.value = false
    },
  })
  if (!searchTerm.value.trim()) {
    const recent = opened.value.length
      ? opened.value
      : activity.value.slice(0, 5)
    return [{ id: 'recent', label: 'Recent work', items: recent.map(asItem) }]
  }
  const items = [
    ...candidates.value.filter((item) => item.type === 'Tool'),
    ...activity.value,
  ]
  return ['Tool', 'Note', 'API request', 'Mock project'].map((type) => ({
    id: type,
    label: type + 's',
    items: items.filter((item) => item.type === type).map(asItem),
  }))
})
const pinned = computed(() =>
  pins.value.flatMap(
    (key) => candidates.value.find((item) => item.key === key) ?? [],
  ),
)
const matching = computed(() =>
  candidates.value.filter((item) =>
    item.title.toLowerCase().includes(pinSearch.value.trim().toLowerCase()),
  ),
)
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
})
let dispose: (() => void) | undefined
let unmounted = false
useEventListener('storage', () => {
  openedKeys.value = readOverviewHistory()
})

function showPins() {
  pinSearch.value = ''
  editPins.value = true
}
function openLinkedPins() {
  if (route.query.pins !== '1') return
  showPins()
  const query = { ...route.query }
  delete query.pins
  void router.replace({ query })
}
watch(() => route.query.pins, openLinkedPins)
function togglePin(key: string) {
  savePins(
    pins.value.includes(key)
      ? pins.value.filter((pin) => pin !== key)
      : [...pins.value, key],
  )
}
function movePin(key: string, nextKey: string | undefined) {
  if (!nextKey) return
  const next = [...pins.value]
  const from = next.indexOf(key)
  const to = next.indexOf(nextKey)
  if (from < 0 || to < 0) return
  next.splice(from, 1)
  next.splice(to, 0, key)
  savePins(next)
}
function savePins(next: string[]) {
  pins.value = next
  writeOverviewPins(next)
}

onMounted(async () => {
  openLinkedPins()
  openedKeys.value = readOverviewHistory()
  try {
    pins.value = readOverviewPins()
  } catch {
    // Start with an empty shortcut list when browser storage is unavailable.
  }
  try {
    const [{ liveQuery }, { getDatabase }] = await Promise.all([
      import('dexie'),
      import('~/utils/database'),
    ])
    if (unmounted) return
    const subscription = liveQuery(async () => {
      const db = getDatabase()
      const [noteRows, folders, playground, mockRows] = await Promise.all([
        db.notes
          .orderBy('updatedAt')
          .reverse()
          .filter((note) => note.kind === 'note' && note.deletedAt === null)
          .toArray(),
        db.notes
          .filter((note) => note.kind === 'folder' && note.deletedAt === null)
          .toArray(),
        db.playground.get('workspace'),
        db.mockProjects.toArray(),
      ])
      const folderTitles = new Map(folders.map(({ id, title }) => [id, title]))
      const noteItems = noteRows.map(
        ({ id, title, updatedAt, parentId }): Activity => ({
          key: 'note:' + id,
          title,
          type: 'Note',
          icon: 'i-lucide-file-text',
          to: { path: '/notes', query: { note: id } },
          at: updatedAt,
          detail: parentId ? folderTitles.get(parentId) : undefined,
        }),
      )
      const history = [...(playground?.value.history ?? [])].sort(
        (a, b) => a.at - b.at,
      )
      const lastRun = new Map(history.map((entry) => [entry.id, entry]))
      const requestItems = [...(playground?.value.requests ?? [])]
        .reverse()
        .map((request): Activity => ({
          key: 'request:' + request.id,
          title: request.name || 'Untitled request',
          type: 'API request',
          detail: [request.method, lastRun.get(request.id)?.status]
            .filter(Boolean)
            .join(' · '),
          icon: 'i-lucide-send',
          to: { path: '/playground', query: { request: request.id } },
          at: lastRun.get(request.id)?.at,
        }))
      const mockItems = mockRows.map(
        ({ slug, value, updatedAt }): Activity => ({
          key: 'mock:' + slug,
          title: value.name || slug,
          type: 'Mock project',
          icon: 'i-lucide-database',
          to: { path: '/mock', query: { project: slug } },
          at: updatedAt,
          detail:
            value.resources.length +
            (value.resources.length === 1 ? ' resource' : ' resources'),
        }),
      )
      const newest = (a: Activity, b: Activity) => (b.at ?? 0) - (a.at ?? 0)
      return {
        notes: noteItems,
        recent: [...noteItems, ...requestItems, ...mockItems].sort(newest),
      }
    }).subscribe({
      next: (snapshot) => {
        notes.value = snapshot.notes
        activity.value = snapshot.recent
        status.value = 'ready'
      },
      error: () => {
        status.value = 'unavailable'
      },
    })
    dispose = () => subscription.unsubscribe()
  } catch {
    status.value = 'unavailable'
  }
})
onBeforeUnmount(() => {
  unmounted = true
  dispose?.()
})
</script>

<template>
  <div class="overview mx-auto max-w-7xl space-y-5">
    <section
      class="overview-heading rounded-[1.1rem] p-5 sm:p-8"
      aria-labelledby="overview-title"
    >
      <div class="relative flex flex-wrap items-start justify-between gap-4">
        <h1
          id="overview-title"
          class="max-w-[17ch] text-3xl leading-tight font-semibold tracking-[-0.045em] sm:text-5xl"
        >
          Your developer workspace
        </h1>
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          class="overview-search"
          icon="i-lucide-search"
          @click="searchOpen = true"
          >Search workspace</UButton
        >
      </div>
      <div
        class="relative mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3"
        role="group"
        aria-label="Quick actions"
      >
        <UButton
          v-for="(action, index) in actions"
          :key="action.path"
          :to="{ path: action.path, query: { new: '1' } }"
          :icon="action.icon"
          color="neutral"
          variant="ghost"
          class="overview-action min-w-0 justify-start gap-2 px-2.5 py-2.5 text-left"
          :class="{
            'overview-action-primary col-span-2 sm:col-span-1': index === 0,
          }"
          size="sm"
          >{{ action.label }}</UButton
        >
      </div>
    </section>

    <div
      class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,0.48fr)]"
    >
      <section
        class="overview-panel workspace-panel min-w-0 rounded-[1rem] border"
        aria-labelledby="recent-title"
      >
        <h2
          id="recent-title"
          class="border-b border-default px-5 py-4 text-lg font-semibold tracking-tight"
        >
          Continue working
        </h2>
        <p
          v-if="status === 'loading'"
          class="p-4 text-sm text-muted"
          role="status"
        >
          Loading workspace activity…
        </p>
        <p v-else-if="status === 'unavailable'" class="p-4 text-sm text-muted">
          Workspace activity is unavailable.
          <NuxtLink to="/settings" class="text-primary underline"
            >Check storage</NuxtLink
          >
        </p>
        <div
          v-else-if="!activity.length"
          class="m-4 space-y-3 rounded-xl border border-dashed border-default bg-muted/40 p-4"
        >
          <p class="text-sm text-muted">
            Start with a note, an API request, or a quick browser prototype.
          </p>
          <div class="flex flex-wrap gap-2">
            <UButton
              :to="{ path: '/notes', query: { new: '1' } }"
              size="xs"
              variant="soft"
              >Create a note</UButton
            >
            <UButton
              :to="{ path: '/playground', query: { new: '1' } }"
              size="xs"
              variant="soft"
              >Try an API request</UButton
            >
            <UButton to="/tools/web-code-runner" size="xs" variant="soft"
              >Open HTML runner</UButton
            >
          </div>
        </div>
        <template v-else>
          <div
            v-if="resume"
            class="overview-resume m-4 flex min-w-0 items-center gap-3 rounded-xl border p-3 sm:p-4"
          >
            <span
              class="overview-tile grid size-10 shrink-0 place-items-center rounded-lg"
              :data-kind="resume.type"
            >
              <UIcon :name="resume.icon" class="size-5" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="text-xs text-muted">Last opened · {{ resume.type }}</p>
              <p class="truncate text-base font-semibold tracking-tight">
                {{ resume.title }}
              </p>
            </div>
            <UButton
              :to="resume.to"
              size="xs"
              variant="solid"
              :aria-label="'Resume ' + resume.title"
              >Resume</UButton
            >
          </div>
          <details
            v-if="opened.length > 1"
            class="mx-4 mb-2 rounded-lg border border-default bg-muted/35 p-2.5"
          >
            <summary
              class="cursor-pointer text-xs font-medium text-muted hover:text-default"
            >
              Recently opened
            </summary>
            <ul class="mt-1">
              <li v-for="item in opened.slice(1)" :key="item.key">
                <NuxtLink :to="item.to" class="overview-recent-link">
                  <UIcon
                    :name="item.icon"
                    class="size-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
                  <span class="shrink-0 text-xs text-muted">{{
                    item.type
                  }}</span>
                </NuxtLink>
              </li>
            </ul>
          </details>
          <div
            role="group"
            aria-label="Filter recent work"
            class="mx-4 my-2 flex flex-wrap gap-1 rounded-lg bg-muted p-1"
          >
            <UButton
              v-for="filter in filters"
              :key="filter.label"
              size="xs"
              :variant="activityFilter === filter.type ? 'soft' : 'ghost'"
              :color="activityFilter === filter.type ? 'primary' : 'neutral'"
              :aria-pressed="activityFilter === filter.type"
              @click="activityFilter = filter.type"
              >{{ filter.label }}</UButton
            >
          </div>
          <p
            v-if="!filteredActivity.length"
            class="px-4 py-3 text-sm text-muted"
          >
            No recent
            {{
              filters
                .find((filter) => filter.type === activityFilter)
                ?.label.toLowerCase()
            }}.
          </p>
          <ul
            v-else
            class="divide-y divide-default px-4 pb-2"
            aria-label="Recent items"
          >
            <li v-for="item in filteredActivity" :key="item.key">
              <NuxtLink
                :to="item.to"
                class="flex min-w-0 items-center gap-3 rounded-lg px-2 py-2.5 hover:bg-elevated"
              >
                <span
                  class="overview-tile grid size-9 shrink-0 place-items-center rounded-lg"
                  :data-kind="item.type"
                >
                  <UIcon :name="item.icon" class="size-4" aria-hidden="true" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-medium">{{
                    item.title
                  }}</span>
                  <span class="block text-xs text-muted"
                    >{{ item.type
                    }}<template v-if="item.detail">
                      · {{ item.detail }}</template
                    ></span
                  >
                </span>
                <span
                  v-if="item.at && Number.isFinite(new Date(item.at).getTime())"
                  class="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted"
                  >{{ date.format(item.at) }}</span
                >
              </NuxtLink>
            </li>
          </ul>
        </template>
      </section>

      <div class="min-w-0 space-y-4">
        <section
          class="overview-panel workspace-panel rounded-[1rem] border p-4"
          aria-labelledby="pin-title"
        >
          <div class="flex items-center justify-between gap-2">
            <h2 id="pin-title" class="font-semibold tracking-tight">
              Pinned shortcuts
            </h2>
            <UButton size="xs" color="neutral" variant="soft" @click="showPins"
              >Manage pins</UButton
            >
          </div>
          <p
            v-if="!pinned.length"
            class="mt-3 rounded-lg bg-muted/50 p-3 text-sm text-muted"
          >
            Pin a tool or note to open it quickly.
          </p>
          <ul v-else class="mt-2 space-y-1">
            <li
              v-for="(item, index) in pinned"
              :key="item.key"
              class="flex min-w-0 items-center gap-0.5 rounded-lg hover:bg-muted"
            >
              <NuxtLink
                :to="item.to"
                class="overview-recent-link min-w-0 flex-1"
              >
                <UIcon
                  :name="item.icon"
                  class="size-4 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span class="min-w-0">
                  <span class="block truncate">{{ item.title }}</span>
                  <span class="block text-xs text-muted">{{ item.type }}</span>
                </span>
              </NuxtLink>
              <UButton
                square
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="index === 0"
                :aria-label="'Move ' + item.title + ' up'"
                title="Move up"
                @click="movePin(item.key, pinned[index - 1]?.key)"
                >↑</UButton
              >
              <UButton
                square
                size="xs"
                color="neutral"
                variant="ghost"
                :disabled="index === pinned.length - 1"
                :aria-label="'Move ' + item.title + ' down'"
                title="Move down"
                @click="movePin(item.key, pinned[index + 1]?.key)"
                >↓</UButton
              >
              <UButton
                square
                size="xs"
                color="neutral"
                variant="ghost"
                :aria-label="'Unpin ' + item.title"
                title="Unpin"
                @click="togglePin(item.key)"
                >×</UButton
              >
            </li>
          </ul>
        </section>
        <ClientOnly><OverviewDriveStatus /></ClientOnly>
      </div>
    </div>

    <nav
      aria-label="Workspace modules"
      class="grid grid-cols-2 gap-2 sm:grid-cols-4"
    >
      <NuxtLink
        v-for="module in modules"
        :key="module.to"
        :to="module.to"
        class="overview-module workspace-panel flex min-w-0 items-center gap-2 rounded-[0.8rem] border px-3 py-3 text-sm font-medium hover:text-primary"
      >
        <span
          class="overview-tile grid size-7 shrink-0 place-items-center rounded-md"
          ><UIcon
            :name="module.icon"
            class="size-4 shrink-0"
            aria-hidden="true"
        /></span>
        {{ module.label }}
      </NuxtLink>
    </nav>

    <UModal
      v-model:open="searchOpen"
      title="Search workspace"
      description="Find tools, notes, requests, and mock projects."
      @after:leave="searchTerm = ''"
    >
      <template #body>
        <UCommandPalette
          v-model:search-term="searchTerm"
          :groups="searchGroups"
          placeholder="Search DevDeck…"
        />
      </template>
    </UModal>
    <UModal
      v-model:open="editPins"
      title="Manage pinned shortcuts"
      description="Choose the tools and notes you want on Overview."
    >
      <template #body>
        <UInput
          v-model="pinSearch"
          class="w-full"
          aria-label="Filter shortcuts"
          placeholder="Filter tools and notes…"
        />
        <p v-if="!matching.length" class="mt-3 text-sm text-muted">
          No matching shortcuts.
        </p>
        <ul v-else class="mt-3 max-h-80 space-y-1 overflow-auto">
          <li v-for="item in matching" :key="item.key">
            <button
              type="button"
              class="flex w-full items-center gap-2 rounded-lg p-2 text-left text-sm hover:bg-elevated"
              :aria-pressed="pins.includes(item.key)"
              @click="togglePin(item.key)"
            >
              <UIcon
                :name="item.icon"
                class="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 truncate">{{ item.title }}</span>
              <span class="text-xs text-muted">{{ item.type }}</span>
              <span class="text-xs text-muted">{{
                pins.includes(item.key) ? 'Pinned' : 'Pin'
              }}</span>
            </button>
          </li>
        </ul>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.overview-heading {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border: 1px solid #224556;
  color: #f2fbff;
  background: linear-gradient(120deg, #14293b 6%, #10263a 54%, #143f43);
  box-shadow: 0 15px 36px -26px #0b293c;
}
.overview-heading::before {
  position: absolute;
  z-index: -1;
  inset: 0;
  content: '';
  pointer-events: none;
  background:
    radial-gradient(ellipse at 86% 12%, #2ad4bb30, transparent 57%),
    linear-gradient(#9ee9de15 1px, transparent 1px),
    linear-gradient(90deg, #9ee9de15 1px, transparent 1px);
  background-size:
    auto,
    28px 28px,
    28px 28px;
  mask-image: linear-gradient(105deg, transparent 25%, #000);
}
.overview-action,
.overview-search {
  border: 1px solid #c6f9f32b;
  color: #effcfc;
  background: #c6f9f30d;
}
.overview-action:hover,
.overview-search:hover {
  color: #fff;
  background: #c6f9f326;
}
.overview-action-primary {
  border-color: #6aebd2;
  color: #103332;
  background: #77e7d2;
}
.overview-action-primary:hover {
  color: #103332;
  background: #a2f4e3;
}
.overview-panel {
  box-shadow:
    0 10px 26px -24px #10263580,
    var(--workspace-shadow);
}
.overview-resume {
  border-color: color-mix(in srgb, var(--ui-primary) 25%, var(--ui-border));
  background: linear-gradient(
    115deg,
    color-mix(in srgb, var(--ui-primary) 10%, var(--ui-bg)),
    var(--ui-bg) 80%
  );
}
.overview-tile {
  --tile-color: var(--ui-primary);
  color: var(--tile-color);
  background: color-mix(in srgb, var(--tile-color) 13%, var(--ui-bg));
}
.overview-tile[data-kind='API request'] {
  --tile-color: var(--color-blue-600);
}
.overview-tile[data-kind='Mock project'] {
  --tile-color: var(--color-violet-600);
}
:global(.dark) .overview-tile[data-kind='API request'] {
  --tile-color: var(--color-blue-400);
}
:global(.dark) .overview-tile[data-kind='Mock project'] {
  --tile-color: var(--color-violet-400);
}
.overview-module:hover {
  border-color: color-mix(in srgb, var(--ui-primary) 30%, var(--ui-border));
}
</style>
