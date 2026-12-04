<script setup lang="ts">
import type { Pair } from '~~/shared/playground'
const rows = defineModel<Pair[]>({ required: true })
defineProps<{ label: string }>()
</script>
<template>
  <fieldset class="min-w-0 space-y-2">
    <legend class="mb-2 font-medium">{{ label }}</legend>
    <div
      v-for="(row, index) in rows"
      :key="index"
      class="flex flex-wrap items-center gap-2 sm:flex-nowrap"
    >
      <UCheckbox
        v-model="row.enabled"
        :aria-label="'Enable ' + label + ' row ' + (index + 1)"
      />
      <UInput
        v-model="row.key"
        placeholder="Name"
        :aria-label="label + ' name ' + (index + 1)"
        class="min-w-24 grow"
      />
      <UInput
        v-model="row.value"
        placeholder="Value"
        :aria-label="label + ' value ' + (index + 1)"
        class="min-w-24 grow"
      />
      <UButton
        icon="i-lucide-x"
        color="neutral"
        variant="ghost"
        :aria-label="'Remove ' + label + ' row ' + (index + 1)"
        @click="rows.splice(index, 1)"
      />
    </div>
    <UButton
      size="sm"
      icon="i-lucide-plus"
      color="neutral"
      variant="outline"
      :disabled="rows.length >= 200"
      @click="rows.push({ key: '', value: '', enabled: true })"
      >Add row</UButton
    >
  </fieldset>
</template>
