---
paths:
  - "**/components/**"
  - "**/*.tsx"
  - "**/*.jsx"
  - "**/*.vue"
  - "**/*.svelte"
---

# UI components ({{orgName}})

- Follow the framework conventions the repo already uses (component style, state store, data
  fetching layer). Look at a neighbouring component first.
- Components stay presentational where possible; data fetching and side effects live in the
  repo's chosen layer (hooks, composables, stores, loaders).
- Accessibility is part of done: semantic elements, labels for inputs, keyboard reachable
  controls, visible focus, alt text, sufficient contrast.
- Every async view handles loading, empty and error states.
- Use the design system's components and tokens; no one-off colours, spacing or fonts.
- User-facing text goes through the repo's i18n layer if it has one.
