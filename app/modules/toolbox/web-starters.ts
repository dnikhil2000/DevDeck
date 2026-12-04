export const webStarters = [
  { name: 'Blank page', source: { html: '', css: '', javascript: '' } },
  {
    name: 'Responsive landing page',
    source: {
      html: '<main>\n  <h1>Build something great</h1>\n  <p>A responsive starting point for your next idea.</p>\n  <a href="#features">Explore features</a>\n  <section id="features"><h2>Features</h2><p>Add your feature details here.</p></section>\n</main>',
      css: 'body { margin: 0; background: #eff6ff; color: #172554; font: 1rem system-ui; }\nmain { width: min(90%, 48rem); margin: auto; padding: clamp(2rem, 8vw, 6rem) 0; }\nh1 { font-size: clamp(2rem, 6vw, 4rem); }\na { color: #1d4ed8; }\nsection { margin-top: 3rem; }',
      javascript: '',
    },
  },
  {
    name: 'Contact form',
    source: {
      html: '<main>\n  <h1>Contact us</h1>\n  <form>\n    <label>Email <input type="email" required></label>\n    <label>Message <textarea required></textarea></label>\n    <button type="button">Check form</button>\n    <p role="status"></p>\n  </form>\n</main>',
      css: 'body { font: 1rem system-ui; padding: 1.5rem; }\nmain { max-width: 30rem; margin: auto; }\nform, label { display: grid; gap: .5rem; }\ninput, textarea, button { padding: .65rem; font: inherit; }',
      javascript:
        "document.querySelector('button').addEventListener('click', () => {\n  if (document.querySelector('form').reportValidity()) {\n    document.querySelector('[role=status]').textContent = 'Form validated. This demo does not send a message.';\n  }\n});",
    },
  },
  {
    name: 'Interactive counter',
    source: {
      html: '<main>\n  <h1>Counter</h1>\n  <output aria-live="polite">0</output>\n  <button>Increment</button>\n</main>',
      css: 'body { font: 1rem system-ui; padding: 2rem; }\nmain { display: grid; justify-items: start; gap: 1rem; }\noutput { font-size: 2rem; }\nbutton { padding: .5rem 1rem; }',
      javascript:
        "let count = 0;\ndocument.querySelector('button').addEventListener('click', () => {\n  document.querySelector('output').textContent = ++count;\n});",
    },
  },
]
