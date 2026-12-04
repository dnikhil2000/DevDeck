<script setup lang="ts">
import { useVirtualizer } from '@tanstack/vue-virtual'
import type { TreeRow } from '../utils/types'

const props = defineProps<{ rows: TreeRow[] }>()
const scroll = useTemplateRef<HTMLDivElement>('scroll')
const collapsed = ref(new Set<number>())
watch(
  () => props.rows,
  () => {
    collapsed.value = new Set()
  },
)
const visible = computed(() => {
  const result: TreeRow[] = []
  for (let index = 0; index < props.rows.length;) {
    const row = props.rows[index]!
    result.push(row)
    index = collapsed.value.has(row.id) ? row.end : index + 1
  }
  return result
})
const virtualizer = useVirtualizer(
  computed(() => ({
    count: visible.value.length,
    getScrollElement: () => scroll.value,
    estimateSize: () => 32,
    getItemKey: (index: number) => visible.value[index]!.id,
    overscan: 10,
  })),
)
function toggle(id: number) {
  const next = new Set(collapsed.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  collapsed.value = next
}
</script>

<template>
  <div
    ref="scroll"
    tabindex="0"
    aria-label="JSON tree"
    class="tool-editor overflow-auto rounded-lg border border-default font-mono text-sm"
  >
    <div
      class="relative"
      :style="{ height: virtualizer.getTotalSize() + 'px' }"
    >
      <div
        v-for="item in virtualizer.getVirtualItems()"
        :key="String(item.key)"
        class="absolute left-0 flex h-8 w-full items-center gap-2 pr-3"
        :style="{
          transform: 'translateY(' + item.start + 'px)',
          paddingLeft: 8 + Math.min(visible[item.index]!.depth, 20) * 16 + 'px',
        }"
      >
        <button
          v-if="visible[item.index]!.end > visible[item.index]!.id + 1"
          type="button"
          class="grid size-6 shrink-0 place-items-center rounded hover:bg-elevated"
          :aria-expanded="!collapsed.has(visible[item.index]!.id)"
          :aria-label="visible[item.index]!.key"
          @click="toggle(visible[item.index]!.id)"
        >
          <UIcon
            :name="
              collapsed.has(visible[item.index]!.id)
                ? 'i-lucide-chevron-right'
                : 'i-lucide-chevron-down'
            "
          />
        </button>
        <span v-else class="w-6 shrink-0" />
        <span class="truncate">{{ visible[item.index]!.key }}</span>
        <span class="truncate text-muted">{{
          visible[item.index]!.preview
        }}</span>
      </div>
    </div>
  </div>
</template>
