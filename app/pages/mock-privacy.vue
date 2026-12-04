<script setup lang="ts">
useSeoMeta({
  title: 'Mock hosting privacy',
  description: 'Public DevDeck mock storage, expiry and rate limits.',
})
</script>
<template>
  <article class="max-w-2xl space-y-6">
    <h1 class="text-4xl font-bold tracking-tight">Mock hosting privacy</h1>
    <section class="space-y-2">
      <h2 class="text-xl font-semibold">Local projects</h2>
      <p class="text-muted">
        Schemas, generated records, and local REST edits are stored in your
        browser. Publishing is optional.
      </p>
    </section>
    <section class="space-y-2">
      <h2 class="text-xl font-semibold">What becomes public</h2>
      <p class="text-muted">
        Anyone with the URL can read generated records. Publishing sends the
        schema, project settings, and seed. Leave private values and personal
        data out of schema labels, enum values, formats, and settings.
      </p>
      <p class="text-muted">
        Public GET requests generate records from the saved definition. POST,
        PUT, PATCH, and DELETE simulate writes. Later GET requests return the
        original seeded data.
      </p>
    </section>
    <section class="space-y-2">
      <h2 class="text-xl font-semibold">Storage and expiry</h2>
      <p class="text-muted">
        Cloudflare KV stores the definition, expiry, and a hash of the
        management token. Expiry defaults to seven days and can be set to one
        through 30 days. Keep the original browser storage to use Unpublish. KV
        changes may take time to propagate.
      </p>
    </section>
    <section class="space-y-2">
      <h2 class="text-xl font-semibold">Rate limiting</h2>
      <p class="text-muted">
        DevDeck uses a keyed, daily hash of the caller’s address to enforce five
        publishes per IP per UTC day and 60 public requests per IP per minute.
        The limiter keeps counters through the end of the UTC day plus a short
        cleanup window. DevDeck does not write raw IP addresses or request
        contents into its records.
      </p>
    </section>
  </article>
</template>
