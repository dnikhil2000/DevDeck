<script setup lang="ts">
const model = defineModel<string>({ required: true })
const six = ref(false)
const presets = [
  { label: 'Every minute', value: '* * * * *' },
  { label: 'Every 15 minutes', value: '*/15 * * * *' },
  { label: 'Every day at 09:00', value: '0 9 * * *' },
  { label: 'Weekdays at 09:00', value: '0 9 * * 1-5' },
  { label: 'Every 30 seconds', value: '*/30 * * * * *' },
]
const fields = computed(() => [
  ...(six.value ? ['Second'] : []),
  'Minute',
  'Hour',
  'Day of month',
  'Month',
  'Day of week',
])
const values = computed(() => model.value.trim().split(/\s+/))
watch(
  () => model.value,
  (value) => {
    const count = value.trim().split(/\s+/).length
    if (count === 5 || count === 6) six.value = count === 6
  },
  { immediate: true },
)
function updateField(index: number, value: string) {
  const next = fields.value.map((_, position) => values.value[position] || '*')
  next[index] = value.trim().replace(/\s+/g, '') || '*'
  model.value = next.join(' ')
}
function updateSeconds(value: boolean) {
  six.value = value
  const current = values.value
  if (value && current.length === 5) model.value = '0 ' + model.value
  if (!value && current.length === 6) model.value = current.slice(1).join(' ')
}
</script>

<template>
  <details class="rounded-lg border border-default p-3">
    <summary class="cursor-pointer font-medium">
      Schedule builder and presets
    </summary>
    <div class="mt-4 space-y-4">
      <div class="flex flex-wrap gap-2">
        <UButton
          v-for="preset in presets"
          :key="preset.value"
          color="neutral"
          variant="outline"
          size="sm"
          @click="model = preset.value"
          >{{ preset.label }}</UButton
        >
      </div>
      <USwitch
        :model-value="six"
        label="Include seconds"
        @update:model-value="updateSeconds"
      />
      <div class="grid gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <UFormField
          v-for="(field, index) in fields"
          :key="field"
          :label="field"
        >
          <UInput
            :model-value="values[index] || '*'"
            @update:model-value="updateField(index, String($event))"
          />
        </UFormField>
      </div>
    </div>
  </details>
</template>
