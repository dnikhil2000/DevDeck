<script setup lang="ts">
import { startLoginNetwork } from '~/modules/drive/login-network'
import { toolCatalog } from '~/modules/toolbox/catalog'

definePageMeta({ layout: false })
useSeoMeta({ title: 'Sign in', robots: 'noindex, nofollow' })
useHead({
  link: [
    {
      rel: 'stylesheet',
      href: 'https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;700&family=Inter:wght@400;500&family=JetBrains+Mono:wght@400;500&display=swap',
    },
  ],
})

const app = useNuxtApp()
const drive = import.meta.client ? app.$driveSync : undefined
const router = useRouter()
const online = useOnline()
const reduced = usePreferredReducedMotion()
const ready = computed(() => drive?.initialized.value)
const busy = computed(() => drive?.busy.value)
const connected = computed(() => Boolean(drive?.account.value))
const label = computed(() =>
  busy.value ? 'Connecting Google Drive…' : 'Continue with Google',
)
const message = computed(() => {
  if (!ready.value) return ''
  if (!online.value)
    return 'You’re offline. Reconnect to sign in with Google.'
  if (!drive?.configured.value)
    return 'Google Drive sign-in is unavailable on this deployment.'
  return drive.status.value.startsWith('Using this browser.')
    ? ''
    : drive.status.value
})

const cards = [
  {
    name: 'Notes',
    icon: 'i-lucide-notebook-pen',
    file: 'release.md',
    color: '#ff6b8a',
    code: '# Deployment checklist\n☑ Verify environment variables\n☑ Run smoke tests\n☐ Review release notes',
  },
  {
    name: 'JSON',
    icon: 'i-lucide-braces',
    file: 'workspace.json',
    color: '#ffd166',
    code: '{\n  "name": "DevDeck",\n  "tools": ' + toolCatalog.length + '\n}',
  },
  {
    name: 'Regex',
    icon: 'i-lucide-regex',
    file: 'Email pattern',
    color: '#8ee3c8',
    code: '/\\b[\\w.]+@\\w+\\.dev\\b/g\n\n3 matches in 12 lines',
  },
  {
    name: 'API Playground',
    icon: 'i-lucide-terminal',
    file: 'deploys.http',
    color: '#a9c4ff',
    code: 'GET /v1/deploys\n200 OK · 84ms\n\n{ "status": "live" }',
  },
]
let characterIndex = 0
const headline = ['Every dev tool.', 'One deck.'].map((line) =>
  line.split(' ').map((word) =>
    Array.from(word, (character) => ({
      character,
      delay: 2.1 + characterIndex++ * 0.03,
    })),
  ),
)
const stats = [
  { value: toolCatalog.length, label: 'tools' },
  { value: 1, label: 'tab' },
  { value: 0, label: 'passwords to manage' },
]
const counts = ref(stats.map(({ value }) => value))
const front = ref(0)
const letters = ref(0)
const hero = useTemplateRef<HTMLElement>('hero')
const deck = useTemplateRef<HTMLElement>('deck')
const canvas = useTemplateRef<HTMLCanvasElement>('network')
const button = useTemplateRef<HTMLButtonElement>('google')
const boot = ref(false)
const bootText = ref('')
const bootFading = ref(false)
const animating = ref(false)
const deckPlaying = ref(false)
const pointer = { x: -1000, y: -1000 }
let shuffle: ReturnType<typeof setInterval> | undefined
let typing: ReturnType<typeof setInterval> | undefined
let bootTimer: ReturnType<typeof setTimeout> | undefined
const animationTimers: ReturnType<typeof setTimeout>[] = []
let counterFrame = 0
let stopNetwork: (() => void) | undefined

function leave() {
  void router.replace('/')
}

function guest() {
  void drive?.disconnect()
  leave()
}

watch(
  connected,
  (linked) => {
    if (linked) leave()
  },
  { immediate: true },
)

function tilt(event: PointerEvent, panel: HTMLElement, login: boolean) {
  if (reduced.value === 'reduce') return
  const bounds = panel.getBoundingClientRect()
  const x = (event.clientX - bounds.left) / bounds.width
  const y = (event.clientY - bounds.top) / bounds.height
  if (login) {
    panel.style.setProperty('--sx', x * 100 + '%')
    panel.style.setProperty('--sy', y * 100 + '%')
    panel.style.setProperty('--ty', (x - 0.5) * 8 + 'deg')
    panel.style.setProperty('--tx', (0.5 - y) * 8 + 'deg')
  } else {
    const networkBounds = canvas.value?.getBoundingClientRect()
    if (networkBounds) {
      pointer.x = event.clientX - networkBounds.left
      pointer.y = event.clientY - networkBounds.top
    }
    deck.value?.style.setProperty('--ry', -8 + (x - 0.5) * 14 + 'deg')
    deck.value?.style.setProperty('--rx', 4 - (y - 0.5) * 10 + 'deg')
  }
}

function resetTilt(event: PointerEvent) {
  const panel = event.currentTarget as HTMLElement
  panel.style.removeProperty('--ty')
  panel.style.removeProperty('--tx')
}

function stopBoot() {
  if (bootFading.value) return
  clearTimeout(bootTimer)
  bootFading.value = true
  animationTimers.push(setTimeout(() => (boot.value = false), 700))
}

function typeCard() {
  clearInterval(typing)
  letters.value = 0
  typing = setInterval(() => {
    if (++letters.value >= (cards[front.value]?.code.length ?? 0))
      clearInterval(typing)
  }, 28)
}

function playDeck() {
  clearInterval(shuffle)
  deckPlaying.value = true
  animating.value = true
  typeCard()
  shuffle = setInterval(() => {
    front.value = (front.value + 1) % cards.length
    typeCard()
  }, 4800)
}

function pauseDeck() {
  clearInterval(shuffle)
  clearInterval(typing)
  deckPlaying.value = false
  letters.value = cards[front.value]?.code.length ?? 0
}

function selectCard(index: number) {
  front.value = index
  pauseDeck()
}

watch(reduced, (preference) => {
  if (preference === 'reduce') pauseDeck()
})

onMounted(() => {
  const reduce = reduced.value === 'reduce'
  if (canvas.value)
    stopNetwork = startLoginNetwork(canvas.value, pointer, reduce)
  if (reduce) return

  animating.value = true
  boot.value = true
  const bootLines = [
    '> booting devdeck',
    '✓ notes',
    '✓ json',
    '✓ regex',
    '✓ api playground',
    '✓ ready',
  ]
  bootLines.forEach((line, index) => {
    animationTimers.push(
      setTimeout(
        () => {
          bootText.value += (index ? '\n' : '') + line
        },
        150 + index * 280,
      ),
    )
  })
  bootTimer = setTimeout(stopBoot, 2000)

  counts.value = stats.map(() => 0)
  let counterStart: number | undefined
  function updateCounters(time: number) {
    counterStart ??= time
    const progress = Math.min((time - counterStart) / 1400, 1)
    counts.value = stats.map(({ value }) =>
      Math.round(value * (1 - (1 - progress) ** 3)),
    )
    if (progress < 1) counterFrame = requestAnimationFrame(updateCounters)
  }
  animationTimers.push(
    setTimeout(() => {
      counterFrame = requestAnimationFrame(updateCounters)
    }, 2900),
  )

  playDeck()
})

onBeforeUnmount(() => {
  clearInterval(shuffle)
  clearInterval(typing)
  clearTimeout(bootTimer)
  animationTimers.forEach((timer) => clearTimeout(timer))
  cancelAnimationFrame(counterFrame)
  stopNetwork?.()
})

useEventListener('keydown', (event) => {
  if (
    event.key !== 'Enter' ||
    event.repeat ||
    boot.value ||
    document.activeElement !== document.body
  )
    return
  button.value?.click()
})
</script>

<template>
  <main class="sign-in">
    <div
      v-if="boot"
      class="boot"
      :class="{ off: bootFading }"
      aria-hidden="true"
      @click="stopBoot"
    >
      <pre>{{ bootText }}</pre>
    </div>
    <div class="login-shell">
      <div class="atmosphere" aria-hidden="true">
        <div class="blob b1" />
        <div class="blob b2" />
        <div class="blob b3" />
        <canvas ref="network" class="network" />
      </div>
      <header class="login-header">
        <NuxtLink to="/" class="brand">
          <img src="/devdeck-mark.svg" width="36" height="36" alt="" />
          DevDeck
        </NuxtLink>
        <NuxtLink to="/" class="workspace-link">
          <UIcon name="i-lucide-arrow-left" aria-hidden="true" />
          Back to workspace
        </NuxtLink>
      </header>
      <section
        ref="hero"
        class="hero"
        aria-label="DevDeck"
        @pointermove="tilt($event, hero!, false)"
        @pointerleave="pointer.x = pointer.y = -1000"
      >
        <h1 aria-label="Every dev tool. One deck.">
          <span
            v-for="(line, lineIndex) in headline"
            :key="lineIndex"
            class="ln"
            :class="{ g2: lineIndex }"
            aria-hidden="true"
          >
            <template v-for="(word, wordIndex) in line" :key="wordIndex">
              <span class="w"
                ><span
                  v-for="({ character, delay }, index) in word"
                  :key="index"
                  class="ch"
                  :style="{ animationDelay: delay + 's' }"
                  >{{ character }}</span
                ></span
              >{{ ' ' }}
            </template>
          </span>
        </h1>
        <p class="sub">
          Your notes, API playground, mock endpoints, and developer tools in a
          single tab.
        </p>
        <div class="stats">
          <div
            v-for="({ label: statLabel }, index) in stats"
            :key="statLabel"
          >
            <b>{{ counts[index] }}</b><span>{{ statLabel }}</span>
          </div>
        </div>
      </section>
      <section class="side" aria-labelledby="login-heading">
        <div
          class="box"
          @pointermove="
            tilt($event, $event.currentTarget as HTMLElement, true)
          "
          @pointerleave="resetTilt"
        >
          <div class="form-heading">
            <div>
              <h2 id="login-heading">Open your workspace</h2>
              <p class="intro">
                Sign in to sync this browser with Google Drive.
              </p>
            </div>
            <span class="sync-mark" aria-hidden="true">
              <UIcon name="i-lucide-cloud" />
            </span>
          </div>
          <button
            ref="google"
            class="g"
            type="button"
            :disabled="!ready || busy || !drive?.configured.value || !online"
            :aria-busy="busy"
            @click="drive?.connect()"
          >
            <svg viewBox="0 0 48 48" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
              />
              <path
                fill="#4285F4"
                d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"
              />
              <path
                fill="#FBBC05"
                d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.4 0 20.1 0 24s.9 7.6 2.6 10.8l7.9-6.1z"
              />
              <path
                fill="#34A853"
                d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"
              />
            </svg>
            <span v-if="busy" class="sp" aria-hidden="true" /><span>{{
              label
            }}</span>
          </button>
          <div class="local-option">
            <button class="guest" type="button" @click="guest">
              <UIcon name="i-lucide-monitor" aria-hidden="true" />
              Continue without signing in
              <UIcon name="i-lucide-arrow-right" aria-hidden="true" />
            </button>
            <p class="note">Your data stays in this browser.</p>
          </div>
          <p class="message" role="status">{{ message }}</p>
          <p class="trust">
            Google handles sign-in. Connecting Drive syncs supported data from
            this browser with your Google Drive workspace.
          </p>
        </div>
      </section>
      <section
        class="showcase"
        aria-label="DevDeck tool previews"
        @pointermove="
          tilt($event, $event.currentTarget as HTMLElement, false)
        "
        @pointerleave="pointer.x = pointer.y = -1000"
      >
        <div class="stage" aria-hidden="true">
          <div ref="deck" class="deck">
            <div
              v-for="(card, i) in cards"
              :key="card.name"
              class="c"
              :data-p="(i - front + cards.length) % cards.length"
            >
              <div class="bar" :style="{ '--d': card.color }">
                <UIcon :name="card.icon" />
                <span>{{ card.name }}</span>
                <span class="preview-file">{{ card.file }}</span>
              </div>
              <pre><span
                v-for="(line, lineIndex) in (animating && i === front && reduced !== 'reduce'
                  ? card.code.slice(0, letters)
                  : card.code).split('\n')"
                :key="lineIndex"
                class="code-line"
                :data-line="lineIndex + 1"
              >{{ line }}</span></pre>
            </div>
          </div>
        </div>
        <div class="deck-controls">
          <button
            v-for="(card, index) in cards"
            :key="card.name"
            type="button"
            :aria-pressed="index === front"
            @click="selectCard(index)"
          >
            <UIcon :name="card.icon" aria-hidden="true" />
            {{ card.name }}
          </button>
          <button
            v-if="reduced !== 'reduce'"
            class="play-control"
            type="button"
            :aria-label="
              deckPlaying ? 'Pause tool previews' : 'Play tool previews'
            "
            :title="
              deckPlaying ? 'Pause tool previews' : 'Play tool previews'
            "
            @click="deckPlaying ? pauseDeck() : playDeck()"
          >
            <UIcon
              :name="deckPlaying ? 'i-lucide-pause' : 'i-lucide-play'"
              aria-hidden="true"
            />
          </button>
        </div>
      </section>
      <footer class="login-footer">
        <NuxtLink to="/tools">Explore the toolbox</NuxtLink>
        <NuxtLink to="/docs">Documentation</NuxtLink>
      </footer>
    </div>
  </main>
</template>

<style scoped>
@property --a {
  syntax: '<angle>';
  inherits: false;
  initial-value: 0deg;
}
.sign-in {
  --bg: #e9eeea;
  --surface: #f6f8f3;
  --panel: #fcfdf9;
  --ink: #132420;
  --dim: #495d56;
  --line: #cbd7cf;
  --acc: #225a56;
  --mint: #087f70;
  --shadow: rgba(23, 67, 54, 0.24);
  --deck-glow: #48b9a5;
  min-block-size: 100dvh;
  background:
    radial-gradient(
      ellipse at 16% 0%,
      color-mix(in srgb, var(--acc) 16%, transparent),
      transparent 54%
    ),
    radial-gradient(
      ellipse at 86% 100%,
      color-mix(in srgb, var(--mint) 13%, transparent),
      transparent 55%
    ),
    var(--bg);
  color: var(--ink);
  font-family: Inter, system-ui, sans-serif;
}
:global(html.dark .sign-in) {
  --bg: #0b1315;
  --surface: #111e21;
  --panel: #152529;
  --ink: #edf7f1;
  --dim: #adc3ba;
  --line: #31484a;
  --acc: #83d9c4;
  --mint: #6be8cc;
  --shadow: rgba(0, 0, 0, 0.5);
  --deck-glow: #228779;
}
.login-shell {
  --edge: clamp(1rem, 4vw, 4rem);
  min-block-size: 100dvh;
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns:
    minmax(var(--edge), 1fr)
    minmax(0, 43rem)
    minmax(0, 34rem)
    minmax(var(--edge), 1fr);
  grid-template-rows:
    auto minmax(min-content, 1fr) minmax(min-content, 1fr)
    auto;
  background: color-mix(in srgb, var(--surface) 72%, transparent);
}
.atmosphere,
.network {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.atmosphere {
  z-index: -1;
  overflow: clip;
}
.atmosphere::before {
  content: '';
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(
      color-mix(in srgb, var(--acc) 13%, transparent) 1px,
      transparent 1px
    ),
    linear-gradient(
      90deg,
      color-mix(in srgb, var(--acc) 13%, transparent) 1px,
      transparent 1px
    );
  background-size: 48px 48px;
  mask-image: radial-gradient(ellipse at 27% 50%, black, transparent 76%);
}
.login-header {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: max(0.9rem, env(safe-area-inset-top)) var(--edge) 0.9rem;
  position: sticky;
  inset-block-start: 0;
  z-index: 5;
  backdrop-filter: blur(20px);
  border-bottom: 1px solid color-mix(in srgb, var(--line) 75%, transparent);
  background: color-mix(in srgb, var(--surface) 72%, transparent);
}
.workspace-link {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.82rem;
  color: var(--dim);
}
.workspace-link:hover {
  color: var(--ink);
}
.workspace-link:focus-visible {
  outline: 2px solid var(--acc);
  outline-offset: 5px;
}
.hero {
  min-width: 0;
  background: none;
  border: 0;
  border-radius: 0;
  color: var(--ink);
  grid-area: 2 / 2;
  align-self: end;
  padding: clamp(2.25rem, 6vh, 5rem) clamp(1rem, 5vw, 4.5rem) 0 0;
}
.blob {
  position: absolute;
  border-radius: 50%;
  filter: blur(85px);
  opacity: 0.24;
  animation: drift 16s ease-in-out infinite alternate;
}
.b1 {
  width: 26rem;
  height: 26rem;
  background: #6d9ebe;
  top: -8rem;
  left: -3rem;
}
.b2 {
  width: 22rem;
  height: 22rem;
  background: #42c4a8;
  bottom: -7rem;
  right: 7%;
  animation-delay: -5s;
}
.b3 {
  width: 16rem;
  height: 16rem;
  background: #97a4da;
  top: 40%;
  left: 45%;
  opacity: 0.13;
  animation-delay: -9s;
}
@keyframes drift {
  to {
    transform: translate(60px, 40px) scale(1.15);
  }
}
.brand {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  font:
    700 1.35rem 'Space Grotesk',
    sans-serif;
  padding: 0;
  min-height: 0;
  letter-spacing: normal;
}
.brand img {
  border-radius: 8px;
}
.hero h1 {
  font:
    700 clamp(2.4rem, 5.4vw, 5rem)/0.99 'Space Grotesk',
    sans-serif;
  letter-spacing: -0.03em;
  margin: 0 0 0.95rem;
}
.sub {
  margin: 0 0 clamp(1.25rem, 4vh, 2.15rem);
  color: var(--dim);
  max-width: 30rem;
  line-height: 1.55;
}
.showcase {
  grid-area: 3 / 2;
  align-self: start;
  min-width: 0;
  padding: 0 clamp(1rem, 5vw, 4.5rem) clamp(2rem, 6vh, 4rem) 0;
}
.stage {
  position: relative;
  isolation: isolate;
  perspective: 1100px;
  height: 14.5rem;
  margin-inline: 0.35rem;
  max-width: 28rem;
}
.stage::before {
  content: '';
  position: absolute;
  z-index: -1;
  inset: 22% -7% -18%;
  background:
    radial-gradient(
      ellipse at 40% 64%,
      color-mix(in srgb, var(--deck-glow) 32%, transparent),
      transparent 68%
    ),
    radial-gradient(
      ellipse at 77% 76%,
      color-mix(in srgb, var(--mint) 24%, transparent),
      transparent 55%
    );
  filter: blur(16px);
}
.deck {
  position: relative;
  height: 100%;
  transform-style: preserve-3d;
  transform: rotateY(var(--ry, -8deg)) rotateX(var(--rx, 4deg));
  transition: transform 0.3s ease-out;
}
.c {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 11.5rem;
  background: linear-gradient(145deg, #192c32, #101e23 65%);
  border: 1px solid #38545c;
  border-radius: 16px;
  box-shadow:
    0 20px 34px -16px #0a252c99,
    inset 0 1px #ffffff14;
  overflow: hidden;
  transition:
    transform 0.9s cubic-bezier(0.3, 1.2, 0.4, 1),
    opacity 0.9s;
}
.c[data-p='0'] {
  transform: none;
  z-index: 4;
  opacity: 1;
}
.c[data-p='1'] {
  transform: translate3d(18px, -30px, -40px) rotate(2.5deg) scale(0.95);
  z-index: 3;
  opacity: 0.8;
}
.c[data-p='2'] {
  transform: translate3d(-14px, -58px, -80px) rotate(-3deg) scale(0.9);
  z-index: 2;
  opacity: 0.5;
}
.c[data-p='3'] {
  transform: translate3d(0, -80px, -120px) scale(0.85);
  z-index: 1;
  opacity: 0.25;
}
.bar {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.65rem 0.9rem;
  border-bottom: 1px solid #232a63;
  font:
    500 0.78rem 'JetBrains Mono',
    monospace;
  color: #8f98d6;
}
.bar i {
  width: 0.6rem;
  height: 0.6rem;
  border-radius: 50%;
  background: var(--d);
}
.bar span {
  margin-left: 0.5rem;
}
pre {
  margin: 0;
  padding: 0.9rem 1rem;
  font:
    400 0.88rem/1.6 'JetBrains Mono',
    monospace;
  color: #d6dbff;
  white-space: pre-wrap;
  min-height: 7rem;
}
pre::after {
  content: '▍';
  color: #8b87ff;
  animation: cur 1s steps(2) infinite;
}
.c:not([data-p='0']) pre::after {
  content: '';
}
@keyframes cur {
  50% {
    opacity: 0;
  }
}
/* login */
.side {
  display: flex;
  align-items: center;
  justify-content: center;
  grid-area: 2 / 3 / span 2 / 4;
  padding: clamp(2.25rem, 6vh, 5rem) 0;
}
.box {
  width: 100%;
  max-width: 28rem;
}
.sync-mark {
  display: grid;
  place-items: center;
  width: 2.65rem;
  height: 2.65rem;
  margin-bottom: 0.95rem;
  border: 1px solid color-mix(in srgb, var(--mint) 34%, var(--line));
  border-radius: 0.85rem;
  color: var(--mint);
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--mint) 17%, var(--panel)),
    color-mix(in srgb, var(--acc) 9%, var(--panel))
  );
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--panel) 65%, transparent);
  font-size: 1.35rem;
}
.form-heading {
  display: flex;
  gap: 0.8rem;
  justify-content: space-between;
  align-items: flex-start;
}
.form-heading .sync-mark {
  flex: none;
  margin: 0;
}
.box h2 {
  font:
    700 clamp(1.55rem, 2.1vw, 2rem) 'Space Grotesk',
    sans-serif;
  letter-spacing: -0.02em;
  margin: 0 0 0.4rem;
}
.box .intro {
  margin: 0 0 1.8rem;
  color: var(--dim);
}
.g {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  font:
    500 1rem Inter,
    sans-serif;
  color: #1f1f1f;
  background: #fff;
  border: 1px solid #747775;
  border-radius: 0.8rem;
  padding: 0.9rem 1rem;
  cursor: pointer;
  transition:
    box-shadow 0.2s,
    transform 0.2s;
}
.g:hover {
  box-shadow: 0 6px 18px color-mix(in srgb, var(--mint) 25%, transparent);
  transform: translateY(-1px);
}
.g:focus-visible {
  outline: 3px solid var(--acc);
  outline-offset: 3px;
}
.g:disabled {
  cursor: default;
  transform: none;
}
.g[aria-busy='true'] {
  cursor: progress;
}
.g svg {
  width: 1.25rem;
  height: 1.25rem;
  flex: none;
}
.sp {
  width: 1.1rem;
  height: 1.1rem;
  border: 2.5px solid #cfd2e6;
  border-top-color: #4285f4;
  border-radius: 50%;
  animation: s 0.7s linear infinite;
  flex: none;
}
.g[aria-busy='true'] svg {
  display: none;
}
@keyframes s {
  to {
    transform: rotate(360deg);
  }
}
.message {
  margin: 0.75rem 0 0;
  font-size: 0.85rem;
  color: var(--dim);
}
.message:empty {
  margin: 0;
}
.trust {
  margin: 1.3rem 0 0;
  padding-top: 1rem;
  border-top: 1px solid var(--line);
  font-size: 0.8rem;
  color: var(--dim);
  line-height: 1.55;
}

.network {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
.ln {
  display: block;
}
.w {
  display: inline-block;
  white-space: nowrap;
}
.ch {
  display: inline-block;
  opacity: 0;
  transform: translateY(0.6em);
  animation: up 0.7s cubic-bezier(0.2, 1.2, 0.4, 1) forwards;
}
.g2 .ch {
  color: var(--acc);
}
.g2 .w:last-child .ch {
  color: color-mix(in srgb, var(--acc) 70%, var(--mint));
}
@keyframes up {
  to {
    opacity: 1;
    transform: none;
  }
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.75rem clamp(1rem, 3vw, 2rem);
  margin: 0 0 1rem;
}
.stats b {
  display: block;
  font:
    700 2rem 'Space Grotesk',
    sans-serif;
  color: var(--ink);
}
.stats span {
  font-size: 0.8rem;
  color: var(--dim);
}
.box {
  position: relative;
  padding: clamp(1.35rem, 3.5vw, 2.45rem);
  border-radius: 1.5rem;
  border: 1px solid transparent;
  background:
    linear-gradient(var(--panel), var(--panel)) padding-box,
    conic-gradient(
        from var(--a),
        var(--line) 55%,
        var(--acc),
        var(--mint),
        var(--line)
      )
      border-box;
  animation: rot 6s linear infinite;
  box-shadow: 0 25px 60px -22px var(--shadow);
}
@keyframes rot {
  to {
    --a: 360deg;
  }
}
.g {
  position: relative;
  overflow: hidden;
}
.g::after {
  content: '';
  position: absolute;
  top: 0;
  left: -60%;
  width: 40%;
  height: 100%;
  background: linear-gradient(
    100deg,
    transparent,
    rgba(79, 70, 229, 0.2),
    transparent
  );
  transform: skewX(-20deg);
  transition: left 0.7s;
}
.g:hover::after {
  left: 130%;
}
@media (prefers-reduced-motion: reduce) {
  .ch {
    opacity: 1 !important;
    transform: none !important;
  }
}
.boot {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: #070a18;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    opacity 0.6s,
    visibility 0.6s;
  cursor: pointer;
}

.boot.off {
  opacity: 0;
  visibility: hidden;
}

.boot pre {
  font:
    500 1rem/1.8 'JetBrains Mono',
    monospace;
  color: #8ee3c8;
  margin: 0;
  min-width: 12rem;
  min-height: 0;
}
.box {
  transform: perspective(900px) rotateX(var(--tx, 0deg))
    rotateY(var(--ty, 0deg));
  transition: transform 0.25s ease-out;
}
.box::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: radial-gradient(
    240px circle at var(--sx, 50%) var(--sy, 0%),
    rgba(139, 135, 255, 0.2),
    transparent 70%
  );
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.3s;
}
.box:hover::before {
  opacity: 1;
}
.hint {
  margin: 0.9rem 0 0;
  font-size: 0.8rem;
  color: var(--dim);
  text-align: center;
}
kbd {
  font:
    500 0.75rem 'JetBrains Mono',
    monospace;
  border: 1px solid var(--line);
  border-bottom-width: 2px;
  border-radius: 6px;
  padding: 0.1rem 0.4rem;
}
.local-option {
  margin-block-start: 0.85rem;
  border: 1px solid var(--line);
  border-radius: 0.8rem;
  background: color-mix(in srgb, var(--surface) 70%, transparent);
  transition: border-color 0.2s;
}
.local-option:focus-within,
.local-option:hover {
  border-color: var(--acc);
}
.guest {
  width: 100%;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 0.65rem;
  padding: 0.72rem 0.8rem 0.18rem;
  text-align: start;
  font-weight: 600;
  font-size: 0.875rem;
  border-radius: 0.8rem;
  color: var(--ink);
  cursor: pointer;
}
.guest > :last-child {
  color: var(--dim);
  transition: transform 0.2s;
}
.guest:hover > :last-child {
  transform: translateX(2px);
}
.guest:focus-visible {
  outline: 2px solid var(--acc);
  outline-offset: 2px;
}
.note {
  margin: 0;
  padding: 0 0.8rem 0.7rem 2.35rem;
  font-size: 0.75rem;
  color: var(--dim);
}
.preview-file {
  margin-inline-start: auto;
  color: #9cbab9;
  font-size: 0.7rem;
}
.bar > :first-child {
  color: var(--d);
}
.code-line {
  display: block;
  min-height: 1lh;
}
.code-line::before {
  content: attr(data-line);
  display: inline-block;
  width: 2.4ch;
  margin-inline-end: 1ch;
  color: #829b9c;
}
.c pre::after {
  content: none;
}
.c[data-p='0'] .code-line:last-child::after {
  content: '▏';
  color: #83d9c4;
  animation: cur 1s steps(2) infinite;
}
.deck-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.28rem;
  width: fit-content;
  max-width: 100%;
  margin-block-start: 1.3rem;
  padding: 0.24rem;
  border: 1px solid color-mix(in srgb, var(--line) 88%, transparent);
  border-radius: 0.85rem;
  background: color-mix(in srgb, var(--surface) 70%, transparent);
}
.deck-controls button {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  padding: 0.42rem 0.68rem;
  border: 1px solid transparent;
  border-radius: 0.6rem;
  color: var(--dim);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
}
.deck-controls button:hover,
.deck-controls button[aria-pressed='true'] {
  color: var(--ink);
  border-color: var(--line);
  background: color-mix(in srgb, var(--panel) 80%, transparent);
}
.deck-controls button[aria-pressed='true'] {
  box-shadow: 0 2px 5px -2px var(--shadow);
}
.deck-controls button:focus-visible,
.login-footer a:focus-visible {
  outline: 2px solid var(--acc);
  outline-offset: 2px;
}
.deck-controls .play-control {
  display: inline-grid;
  place-items: center;
  min-width: 2rem;
  min-height: 2rem;
  padding: 0.4rem;
}
.login-footer {
  grid-column: 1 / -1;
  display: flex;
  flex-wrap: wrap;
  gap: 0.65rem 1.4rem;
  align-items: center;
  justify-content: center;
  padding: 0.95rem var(--edge) max(0.95rem, env(safe-area-inset-bottom));
  border-top: 1px solid var(--line);
  color: var(--dim);
  font-size: 0.8rem;
}
.login-footer a:hover {
  color: var(--ink);
  text-decoration: underline;
}
@media (min-width: 901px) and (max-height: 780px) {
  .sync-mark {
    display: none;
  }
  .hero {
    padding-block-start: clamp(0.65rem, 2.8vh, 1.5rem);
  }
  .hero h1 {
    font-size: clamp(2rem, 7.6vh, 3.55rem);
    margin-block-end: 0.6rem;
  }
  .sub {
    margin-block-end: 0.75rem;
  }
  .stats {
    margin-block-end: 0.35rem;
  }
  .stats b {
    font-size: 1.45rem;
  }
  .showcase,
  .side {
    padding-block-end: clamp(0.65rem, 2.8vh, 1.5rem);
  }
  .side {
    padding-block-start: clamp(0.65rem, 2.8vh, 1.5rem);
  }
  .stage {
    height: clamp(9.5rem, 24vh, 12.5rem);
  }
  .c {
    height: clamp(7.75rem, 19vh, 10rem);
  }
  .deck-controls {
    margin-block-start: 0.75rem;
  }
  .box {
    padding-block: clamp(1rem, 3vh, 1.75rem);
  }
  .box .intro {
    margin-block-end: 1rem;
  }
  .trust {
    margin-block-start: 0.75rem;
    padding-block-start: 0.65rem;
  }
}
@media (min-width: 901px) and (max-height: 620px) {
  .login-header,
  .login-footer {
    padding-block: 0.55rem;
  }
  .stats {
    display: none;
  }
  .c[data-p='1'] {
    transform: translate3d(14px, -15px, -36px) rotateZ(2deg);
  }
  .c[data-p='2'] {
    transform: translate3d(-10px, -25px, -80px) rotateZ(-3deg);
  }
  .c[data-p='3'] {
    transform: translate3d(8px, -36px, -120px) rotateZ(4deg);
  }
}
@media (min-width: 901px) and (max-height: 520px) {
  .hero,
  .side {
    padding-block-start: 0.5rem;
  }
  .hero h1 {
    font-size: clamp(1.85rem, 6.8vh, 2.25rem);
  }
  .showcase,
  .side {
    padding-block-end: 0.5rem;
  }
  .stage {
    height: 7.5rem;
  }
  .c {
    height: 6.75rem;
  }
  .c pre {
    font-size: 0.67rem;
    line-height: 1.35;
    padding-block: 0.42rem;
  }
  .c .bar {
    padding-block: 0.35rem;
  }
  .deck-controls {
    margin-block-start: 0.45rem;
  }
  .box h2 {
    font-size: 1.55rem;
  }
  .box .intro {
    margin-block-end: 0.65rem;
  }
  .g {
    padding-block: 0.55rem;
  }
  .guest {
    padding-block-start: 0.5rem;
  }
  .note {
    padding-block-end: 0.5rem;
  }
  .trust {
    margin-block-start: 0.55rem;
    padding-block-start: 0.5rem;
  }
}
@media (max-width: 900px) {
  .sync-mark {
    width: 2.25rem;
    height: 2.25rem;
    margin-bottom: 0.65rem;
  }
  .login-shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
  }
  .hero,
  .side,
  .showcase {
    grid-area: auto;
    width: min(100%, 36rem);
    margin-inline: auto;
    padding-inline: var(--edge);
  }
  .hero {
    padding-block: 2rem 0;
  }
  .hero h1 {
    font-size: clamp(2rem, 8.4vw, 3.6rem);
  }
  .sub {
    margin-bottom: 0;
  }
  .stats {
    display: none;
  }
  .side {
    padding-block: 1.4rem 0;
  }
  .box {
    max-width: none;
  }
  .box h2 {
    font-size: 1.55rem;
  }
  .box .intro {
    margin-bottom: 1rem;
  }
  .showcase {
    padding-block: 1.3rem 2rem;
  }
  .stage {
    height: 14rem;
    margin-inline: 0.55rem;
  }
}
@media (max-width: 360px) {
  .login-header {
    gap: 0.5rem;
  }
  .workspace-link {
    font-size: 0.72rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  * {
    animation: none !important;
    transition: none !important;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hero h1 .ch {
    opacity: 1;
  }
  .deck,
  .box {
    transform: none;
  }
}
</style>
