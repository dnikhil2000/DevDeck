<script setup lang="ts">
import { getDatabase } from '~/utils/database'
import {
  managementToken,
  publicDefinition,
  publicId,
  withinPublishLimit,
  type PublishedMock,
} from '~~/shared/mock/publishing'
import type { Project } from '~~/shared/mock/schema'
import { z } from 'zod'

const props = defineProps<{ project: Project }>()
const toast = useToast()
const enabled = ref(false)
const open = ref(false)
const confirmed = ref(false)
const days = ref(7)
const waiting = ref(false)
const error = ref('')
const records = ref<PublishedMock[]>([])
const active = computed(() =>
  records.value.filter((record) => record.expiresAt > Date.now()),
)
const endpoint = (id: string, name: string) =>
  location.origin + '/m/' + id + '/' + name
const publishResponse = z.object({
  id: z.string().regex(publicId),
  token: z.string().regex(managementToken),
  expiresAt: z.number().int().positive(),
})
async function refresh() {
  try {
    records.value = await getDatabase()
      .mockPublications.where('slug')
      .equals(props.project.slug)
      .toArray()
  } catch {
    error.value =
      'Local storage is unavailable. Enable it before publishing so the management token can be saved.'
  }
}
onMounted(async () => {
  try {
    const result = await $fetch<{ enabled?: boolean }>('/api/mock/capability')
    if (result?.enabled === true) {
      enabled.value = true
      await refresh()
    }
  } catch {
    /* A static site has no capability endpoint. */
  }
})
watch(
  () => props.project.slug,
  () => {
    if (enabled.value) void refresh()
  },
)
function show() {
  confirmed.value = false
  days.value = 7
  error.value = ''
  open.value = true
}
async function publish() {
  if (!confirmed.value || waiting.value) return
  const slug = props.project.slug
  waiting.value = true
  error.value = ''
  try {
    const db = getDatabase()
    await db.open()
    const parsed = publicDefinition.safeParse(props.project)
    if (!parsed.success)
      throw new Error(
        parsed.error.issues[0]?.message || 'Invalid project definition.',
      )
    const payload = {
      definition: parsed.data,
      days: days.value,
      confirmed: true,
    }
    if (
      !withinPublishLimit(
        new TextEncoder().encode(JSON.stringify(payload)).length,
      )
    )
      throw new Error('The project exceeds the 32 KiB publish limit.')
    const response = publishResponse.parse(
      await $fetch('/api/mock/publish', { method: 'POST', body: payload }),
    )
    try {
      await db.mockPublications.put({
        ...response,
        slug,
        resources: parsed.data.resources.map((resource) => resource.name),
      })
    } catch {
      try {
        await $fetch('/api/mock/' + response.id, {
          method: 'DELETE',
          headers: { Authorization: 'Bearer ' + response.token },
        })
      } catch {
        throw new Error(
          'The management token could not be saved. The mock may remain public until it expires.',
        )
      }
      throw new Error(
        'The management token could not be saved locally, so the mock was unpublished.',
      )
    }
    await refresh()
    open.value = false
    toast.add({ title: 'Public mock published', color: 'success' })
  } catch (failure) {
    const message = (failure as { data?: { statusMessage?: string } }).data
      ?.statusMessage
    error.value =
      message ||
      (failure instanceof Error ? failure.message : 'Could not publish mock.')
  } finally {
    waiting.value = false
  }
}
async function unpublish(record: PublishedMock) {
  if (waiting.value) return
  waiting.value = true
  error.value = ''
  try {
    await $fetch('/api/mock/' + record.id, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer ' + record.token },
    }).catch(
      (error: { statusCode?: number; data?: { statusMessage?: string } }) => {
        if (
          error.statusCode !== 404 ||
          error.data?.statusMessage !== 'Mock not found or expired'
        )
          throw error
      },
    )
    await getDatabase().mockPublications.delete(record.id)
    await refresh()
    toast.add({ title: 'Public mock unpublished', color: 'success' })
  } catch (failure) {
    const message = (failure as { data?: { statusMessage?: string } }).data
      ?.statusMessage
    error.value = message || 'Could not unpublish mock. Try again.'
  } finally {
    waiting.value = false
  }
}
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value)
    toast.add({ title: 'Copied public URL', color: 'success' })
  } catch {
    error.value = 'Clipboard access is unavailable. Copy the link manually.'
  }
}
</script>

<template>
  <section
    v-if="enabled"
    aria-label="Public mock hosting"
    class="space-y-3 rounded-xl border border-default p-4"
  >
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h2 class="font-semibold">Public mock hosting</h2>
      <UButton variant="outline" :disabled="waiting" @click="show"
        >Publish mock</UButton
      >
    </div>
    <NuxtLink to="/mock-privacy" class="text-sm text-primary hover:underline"
      >Mock hosting privacy and limits</NuxtLink
    >
    <UAlert v-if="error && !open" color="error" :description="error" />
    <ul v-if="active.length" class="space-y-2">
      <li
        v-for="record in active"
        :key="record.id"
        class="space-y-2 rounded border border-default p-3"
      >
        <p class="text-sm text-muted">
          Expires {{ new Date(record.expiresAt).toLocaleString() }}
        </p>
        <div
          v-for="name in record.resources"
          :key="name"
          class="flex flex-wrap items-center gap-2"
        >
          <a
            :href="endpoint(record.id, name)"
            class="break-all text-sm text-primary hover:underline"
            target="_blank"
            rel="noopener noreferrer"
            >{{ endpoint(record.id, name) }}</a
          >
          <UButton
            size="sm"
            variant="ghost"
            @click="copy(endpoint(record.id, name))"
            >Copy URL</UButton
          >
        </div>
        <UButton
          color="error"
          variant="outline"
          size="sm"
          :disabled="waiting"
          @click="unpublish(record)"
          >Unpublish</UButton
        >
      </li>
    </ul>
    <UModal
      v-model:open="open"
      title="Publish mock"
      description="This schema and its generated data will be publicly accessible to anyone with the link."
    >
      <template #body>
        <div class="space-y-3">
          <p class="text-sm text-muted">
            Remove private values from field options and project settings before
            publishing.
          </p>
          <UFormField label="Days until expiry"
            ><UInputNumber v-model="days" :min="1" :max="30"
          /></UFormField>
          <UCheckbox
            v-model="confirmed"
            label="I confirm this schema and its generated data may be public"
          />
          <UAlert v-if="error" color="error" :description="error" />
        </div>
      </template>
      <template #footer
        ><UButton :disabled="!confirmed" :loading="waiting" @click="publish"
          >Confirm publication</UButton
        ></template
      >
    </UModal>
  </section>
</template>
