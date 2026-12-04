<script setup lang="ts">
import type { workspaceLinks } from '~/utils/navigation'
import type { RouteLocationRaw } from 'vue-router'

defineProps<{
  groups: { label: string; links: typeof workspaceLinks }[]
  activeTo?: string
  label: string
  shortcuts?: {
    key: string
    label: string
    icon: string
    to: RouteLocationRaw
  }[]
}>()
defineEmits<{ select: [] }>()
const route = useRoute()
</script>

<template>
  <nav class="navigation nav-groups" :aria-label="label">
    <template v-for="(group, index) in groups" :key="group.label">
      <div v-if="index === 1 && shortcuts" class="nav-group nav-shortcuts">
        <div class="nav-shortcut-heading">
          <span class="nav-label nav-heading">Shortcuts</span>
          <NuxtLink
            :to="{ path: '/', query: { pins: '1' } }"
            class="nav-label nav-manage"
            @click="$emit('select')"
            >Manage</NuxtLink
          >
        </div>
        <NuxtLink
          v-for="item in shortcuts"
          :key="item.key"
          :to="item.to"
          class="nav-link"
          :title="item.label"
          @click="$emit('select')"
        >
          <span class="nav-icon" aria-hidden="true"
            ><UIcon :name="item.icon"
          /></span>
          <span class="nav-label truncate">{{ item.label }}</span>
        </NuxtLink>
      </div>
      <div
        class="nav-group"
        :class="{ 'nav-support': index === groups.length - 1 }"
      >
        <span class="nav-label nav-heading">{{ group.label }}</span>
        <NuxtLink
          v-for="item in group.links"
          :key="item.to"
          :to="item.to"
          :aria-label="item.label"
          :title="item.label"
          :aria-current="
            activeTo === item.to
              ? route.path === item.to
                ? 'page'
                : 'location'
              : undefined
          "
          :class="{ 'nav-active': activeTo === item.to }"
          class="nav-link"
          @click="$emit('select')"
        >
          <span class="nav-icon"><UIcon :name="item.icon" /></span>
          <span class="nav-label">{{ item.label }}</span>
        </NuxtLink>
      </div>
    </template>
  </nav>
</template>
