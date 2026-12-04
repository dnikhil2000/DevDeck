<script setup lang="ts">
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'
import { getDatabase } from '~/utils/database'
import { storeImage } from './images'
const props = defineProps(nodeViewProps)
const url = ref('')
const lightbox = ref(false)
const error = ref('')
watch(
  () => String(props.node.attrs.imageId),
  async (id, _, cleanup) => {
    let current = true
    let objectUrl = ''
    cleanup(() => {
      current = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    })
    url.value = ''
    try {
      const image = await getDatabase().noteImages.get(id)
      if (current && image) {
        objectUrl = URL.createObjectURL(image.blob)
        url.value = objectUrl
      }
    } catch {
      if (current) error.value = 'Image could not be loaded.'
    }
  },
  { immediate: true },
)
async function replace(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    props.updateAttributes({ imageId: await storeImage(file) })
  } catch (failure) {
    error.value = String(failure)
  }
}
function resize(event: PointerEvent) {
  const figure = (event.currentTarget as HTMLElement).closest('figure')!
  const start = event.clientX
  const width = figure.clientWidth
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  const drag = (next: PointerEvent) => {
    figure.style.width = Math.max(80, width + next.clientX - start) + 'px'
  }
  handle.addEventListener('pointermove', drag)
  function stop(next: PointerEvent) {
    handle.removeEventListener('pointermove', drag)
    props.updateAttributes({
      width: Math.max(80, width + next.clientX - start),
    })
  }
  handle.addEventListener('pointerup', stop, { once: true })
  handle.addEventListener(
    'lostpointercapture',
    () => handle.removeEventListener('pointermove', drag),
    { once: true },
  )
}
</script>
<template>
  <NodeViewWrapper>
    <figure
      contenteditable="false"
      class="group relative my-3 max-w-full"
      :class="
        node.attrs.align === 'right'
          ? 'ml-auto'
          : node.attrs.align === 'center'
            ? 'mx-auto'
            : ''
      "
      :style="{
        width: node.attrs.width ? node.attrs.width + 'px' : 'fit-content',
      }"
    >
      <button
        v-if="url"
        type="button"
        class="block max-w-full"
        aria-label="Open image"
        @click="lightbox = true"
      >
        <img
          :src="url"
          :alt="node.attrs.alt"
          class="max-w-full rounded"
          loading="lazy"
        />
      </button>
      <p v-else class="text-muted">{{ error || 'Image unavailable' }}</p>
      <figcaption
        v-if="node.attrs.caption"
        class="text-center text-sm text-muted"
      >
        {{ node.attrs.caption }}
      </figcaption>
      <button
        type="button"
        aria-label="Resize image"
        class="absolute right-0 top-0 cursor-ew-resize rounded bg-default px-1 opacity-0 focus:opacity-100 group-hover:opacity-100"
        @pointerdown.prevent="resize"
        @keydown.left.prevent="
          updateAttributes({
            width: Math.max(80, Number(node.attrs.width || 300) - 20),
          })
        "
        @keydown.right.prevent="
          updateAttributes({ width: Number(node.attrs.width || 300) + 20 })
        "
      >
        ↔
      </button>
      <details class="text-xs">
        <summary>Image options</summary>
        <div class="flex flex-wrap gap-2">
          <label
            >Alt text
            <input
              class="border border-default bg-default"
              :value="node.attrs.alt"
              @change="
                updateAttributes({
                  alt: ($event.target as HTMLInputElement).value,
                })
              "
          /></label>
          <label
            >Caption
            <input
              class="border border-default bg-default"
              :value="node.attrs.caption"
              @change="
                updateAttributes({
                  caption: ($event.target as HTMLInputElement).value,
                })
              "
          /></label>
          <label
            >Alignment
            <select
              class="bg-default"
              :value="node.attrs.align"
              @change="
                updateAttributes({
                  align: ($event.target as HTMLSelectElement).value,
                })
              "
            >
              <option value="left">Left</option>
              <option value="center">Center</option>
              <option value="right">Right</option>
            </select></label
          >
          <label
            >Replace
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              @change="replace"
          /></label>
          <button
            type="button"
            class="text-error underline"
            @click="deleteNode()"
          >
            Delete image
          </button>
        </div>
      </details>
      <UModal v-model:open="lightbox" title="Note image"
        ><template #body
          ><img
            :src="url"
            :alt="node.attrs.alt"
            class="mx-auto max-h-[75vh] max-w-full object-contain" /></template
      ></UModal>
    </figure>
  </NodeViewWrapper>
</template>
