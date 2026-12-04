import withNuxt from './.nuxt/eslint.config.mjs'

export default withNuxt(
  { ignores: ['.netlify/**', '.vercel/**', 'dist/**'] },
  { rules: { 'vue/html-self-closing': 'off' } },
)
