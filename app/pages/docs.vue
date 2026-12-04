<script setup lang="ts">
useSeoMeta({
  title: 'Documentation',
  description:
    'Learn how to search DevDeck, manage local storage, and install the workspace.',
})
</script>

<template>
  <article class="max-w-3xl space-y-3">
    <section
      class="workspace-doc-section workspace-panel space-y-2 rounded-xl border"
    >
      <h2 class="text-xl font-semibold">Navigate the workspace</h2>
      <p class="text-muted">
        Use the sidebar or press Ctrl+K on Windows and Linux, or Command+K on
        macOS, to search for a page. Set the theme from the top bar or Settings.
      </p>
    </section>
    <section
      class="workspace-doc-section workspace-panel space-y-2 rounded-xl border"
    >
      <h2 class="text-xl font-semibold">Keep a local backup</h2>
      <p class="text-muted">
        DevDeck stores settings and Toolbox inputs in IndexedDB. Export a backup
        from Settings before clearing site data or switching devices. Importing
        a backup replaces the saved data included in the backup.
      </p>
    </section>
    <section
      class="workspace-doc-section workspace-panel space-y-2 rounded-xl border"
    >
      <h2 class="text-xl font-semibold">Install DevDeck</h2>
      <p class="text-muted">
        On a supported browser, use its Install app or Add to Home Screen
        command. Open DevDeck online once so the service worker can cache the
        workspace for offline use.
      </p>
    </section>
    <section
      class="workspace-doc-section workspace-panel space-y-2 rounded-xl border"
    >
      <h2 class="text-xl font-semibold">Privacy</h2>
      <p class="text-muted">
        Workspace data is stored locally. If you connect Google Drive, eligible
        workspace data also syncs to your Drive.
      </p>
      <NuxtLink
        to="/mock-privacy"
        class="inline-flex text-sm font-medium text-primary hover:underline"
        >Mock hosting privacy</NuxtLink
      >
    </section>
  </article>
</template>
