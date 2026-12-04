<script setup lang="ts">
import type { Simulation } from '~~/shared/mock/schema'
const value = defineModel<Simulation>({ required: true })
</script>
<template>
  <div class="grid gap-3 sm:grid-cols-3">
    <UFormField label="Minimum delay (ms)"
      ><UInputNumber v-model="value.min" :min="0" :max="10000"
    /></UFormField>
    <UFormField label="Maximum delay (ms)"
      ><UInputNumber v-model="value.max" :min="0" :max="10000"
    /></UFormField>
    <UFormField label="Error rate (%)"
      ><UInputNumber v-model="value.errorRate" :min="0" :max="100"
    /></UFormField>
    <UFormField label="Error status"
      ><UInputNumber v-model="value.status" :min="400" :max="599"
    /></UFormField>
    <UFormField label="Error body"
      ><UInput v-model="value.body" maxlength="4000"
    /></UFormField>
    <USwitch v-model="value.offline" label="Simulate offline" />
  </div>
</template>
