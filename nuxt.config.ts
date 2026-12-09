import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { workspaceLinks } from './app/utils/navigation'
import { toolCatalog } from './app/modules/toolbox/catalog'

export default defineNuxtConfig({
  buildDir: '.nuxt',
  compatibilityDate: '2026-01-01',
  modules: [
    '@nuxt/ui',
    '@nuxt/image',
    '@vueuse/nuxt',
    '@pinia/nuxt',
    '@nuxtjs/seo',
    '@vite-pwa/nuxt',
    '@nuxt/eslint',
  ],
  css: ['~/assets/css/main.css'],
  typescript: { strict: true },
  experimental: { payloadExtraction: false, entryImportMap: false },
  runtimeConfig: {
    proxyEnabled: false,
    googleDriveClientSecret: '',
    googleDriveSessionKey: '',
    public: {
      proxyAvailable: false,
      googleDriveClientId:
        process.env.NUXT_PUBLIC_GOOGLE_DRIVE_CLIENT_ID || '',
    },
  },
  site: {
    name: 'DevDeck',
    url: process.env.NUXT_SITE_URL,
    description: 'A browser-local developer workspace.',
  },
  ogImage: { enabled: false },
  aiReady: false,
  skewProtection: false,
  sitemap: { zeroRuntime: true },
  devtools: { enabled: false },
  telemetry: false,
  image: { provider: 'none' },
  fonts: {
    families: ['Inter', 'Space Grotesk', 'JetBrains Mono'].map((name) => ({
      name,
      provider: 'none',
    })),
  },
  icon: {
    provider: 'none',
    clientBundle: {
      scan: true,
      icons: [...toolCatalog, ...workspaceLinks].map((tool) =>
        tool.icon.replace('i-lucide-', 'lucide:'),
      ),
    },
    serverBundle: false,
    fallbackToApi: false,
  },
  colorMode: {
    preference: 'system',
    storage: 'sessionStorage',
    storageKey: 'devdeck-theme-bootstrap',
  },
  routeRules: {
    '/': { prerender: true },
    '/tools': { prerender: true },
    ...Object.fromEntries(
      toolCatalog.map((tool) => ['/tools/' + tool.slug, { prerender: true }]),
    ),
    '/docs': { prerender: true },
    '/robots.txt': { prerender: true },
    '/mock-privacy': { prerender: true },
    '/mock': { ssr: false, prerender: true, robots: false },
    '/notes': { ssr: false, prerender: true, robots: false },
    '/playground': { ssr: false, prerender: true, robots: false },
    '/settings': { prerender: true, robots: false },
    '/login': { prerender: true, robots: false },
  },
  vite: {
    worker: { format: 'es' },
    optimizeDeps: { include: ['dexie', 'zod', 'lz-string'] },
  },
  hooks: {
    ready(nuxt) {
      if (nuxt.options.dev) return
      // The PWA module registers its asset hook during setup. Append our hook after it.
      nuxt.hook('nitro:build:public-assets', async (nitro) => {
        const root = nitro.options.output.publicDir
        const worker = join(root, 'sw.js')
        const [source, runtime, msw] = await Promise.all([
          readFile(worker, 'utf8'),
          readFile(join(root, 'mock-runtime.js')),
          readFile(join(root, 'mockServiceWorker.js')),
        ])
        const revision = createHash('sha256')
          .update(runtime)
          .update(msw)
          .digest('hex')
          .slice(0, 16)
        const script = JSON.stringify('/mock-runtime.js?v=' + revision)
        await writeFile(worker, 'importScripts(' + script + ')\n' + source)
      })
    },
  },
  nitro: {
    prerender: { crawlLinks: true },
    cloudflare: { nodeCompat: true },
    hooks: {
      'prerender:config'(config) {
        // Render against the current build rather than serve existing static HTML.
        config.serveStatic = false
      },
    },
  },
  pwa: {
    registerType: 'autoUpdate',
    manifest: {
      id: '/',
      name: 'DevDeck',
      short_name: 'DevDeck',
      description: 'A browser-local developer workspace.',
      start_url: '/',
      display: 'standalone',
      theme_color: '#111823',
      background_color: '#111823',
      icons: [
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
        {
          src: '/icon-512.png',
          sizes: '512x512',
          type: 'image/png',
          purpose: 'any maskable',
        },
      ],
    },
    generateSW: {
      navigateFallback: null,
      globIgnores: ['**/_nuxt/{en_IN,de,fr,es,ja}-*.js'],
      runtimeCaching: [
        {
          urlPattern: ({ request, url, sameOrigin }) =>
            request.mode === 'navigate' &&
            sameOrigin &&
            /^\/(?:tools|docs|settings|playground|mock|mock-privacy|notes)?\/?$/.test(
              url.pathname,
            ),
          handler: 'NetworkFirst',
          options: {
            cacheName: 'devdeck-page-visits',
            expiration: { maxEntries: 20, maxAgeSeconds: 604800 },
          },
        },
        {
          urlPattern: /\/_nuxt\/(?:en_IN|de|fr|es|ja)-[^/]+\.js$/,
          handler: 'CacheFirst',
          options: {
            cacheName: 'devdeck-mock-locales',
            expiration: { maxEntries: 30, maxAgeSeconds: 2592000 },
          },
        },
      ],
      globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
    },
  },
})
