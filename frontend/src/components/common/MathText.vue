<script setup lang="ts">
import { computed } from 'vue'
import katex from 'katex'
// Loaded with this lazy chunk, so /login does not download the math stylesheet
import 'katex/dist/katex.min.css'
import DOMPurify from 'dompurify'

const props = withDefaults(
  defineProps<{
    text: string
    blockClass?: string
  }>(),
  { blockClass: '' },
)

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderMarkdownSafe(escaped: string): string {
  let out = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  // Only a delimiter of exactly two underscores counts, so blanks such as ________ stay literal
  out = out.replace(/(?<!_)__(?!_)(.+?)(?<!_)__(?!_)/g, '<u>$1</u>')
  out = out.replace(/(^|[^*])\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/\n/g, '<br />')
  return out
}

function renderWithKatex(raw: string): string {
  const escaped = escapeHtml(raw)
  const segments: { type: 'text' | 'math'; content: string; display: boolean }[] = []
  let i = 0
  while (i < escaped.length) {
    if (escaped.startsWith('$$', i)) {
      const end = escaped.indexOf('$$', i + 2)
      if (end !== -1) {
        segments.push({ type: 'math', content: escaped.slice(i + 2, end), display: true })
        i = end + 2
        continue
      }
    }
    if (escaped[i] === '$') {
      const end = escaped.indexOf('$', i + 1)
      if (end !== -1 && end > i + 1) {
        const content = escaped.slice(i + 1, end)
        segments.push({ type: 'math', content, display: false })
        i = end + 1
        continue
      }
    }
    let next = escaped.indexOf('$', i)
    if (next === -1) next = escaped.length
    if (next === i) {
      segments.push({ type: 'text', content: '$', display: false })
      i += 1
    } else {
      segments.push({ type: 'text', content: escaped.slice(i, next), display: false })
      i = next
    }
  }

  return segments
    .map((seg) => {
      if (seg.type === 'text') return renderMarkdownSafe(seg.content)
      const math = seg.content
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
      try {
        return katex.renderToString(math, {
          displayMode: seg.display,
          throwOnError: false,
          strict: 'ignore',
          output: 'htmlAndMathml',
        })
      } catch {
        return `<code>${escapeHtml(math)}</code>`
      }
    })
    .join('')
}

// Raw HTML is only honored inside complete <table>…</table> or <svg>…</svg> blocks (clean tables and simple
// diagrams in questions). Everything else is escaped as plain text, as before.
const HTML_BLOCK = /<(table|svg)\b[\s\S]*?<\/\1>/gi

function renderMathInBlock(block: string): string {
  return block.replace(/\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g, (_m, display: string | undefined, inline: string | undefined) => {
    try {
      return katex.renderToString(display ?? inline ?? '', { displayMode: !!display, throwOnError: false, strict: 'ignore', output: 'htmlAndMathml' })
    } catch {
      return escapeHtml(display ?? inline ?? '')
    }
  })
}

function renderContent(raw: string): string {
  let out = ''
  let last = 0
  for (const match of raw.matchAll(HTML_BLOCK)) {
    out += renderWithKatex(raw.slice(last, match.index))
    out += `<div class="math-block">${renderMathInBlock(match[0])}</div>`
    last = match.index! + match[0].length
  }
  return out + renderWithKatex(raw.slice(last))
}

const rendered = computed(() => {
  const html = renderContent(props.text || '')
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, svgFilters: false, mathMl: true },
    ADD_ATTR: ['class', 'style', 'aria-hidden', 'xmlns', 'encoding'],
    // Executable or externally-loading elements are never allowed; on* attributes are always stripped
    FORBID_TAGS: ['script', 'foreignObject', 'style', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'textarea', 'select',
      'a', 'img', 'image', 'use', 'animate', 'animateMotion', 'animateTransform', 'set', 'link', 'meta'],
    FORBID_ATTR: ['href', 'xlink:href', 'src', 'srcset', 'action', 'formaction'],
  })
})
</script>

<template>
  <div :class="['math-text leading-relaxed break-words', blockClass]" v-html="rendered" />
</template>

<style scoped>
.math-text :deep(p) {
  margin: 0.5rem 0;
}
.math-text :deep(strong) {
  font-weight: 700;
}
.math-text :deep(em) {
  font-style: italic;
}
.math-text :deep(.math-block) {
  margin: 0.75rem 0;
  max-width: 100%;
  overflow-x: auto;
}
.math-text :deep(table) {
  border-collapse: collapse;
  font-size: 0.95em;
}
.math-text :deep(th),
.math-text :deep(td) {
  border: 1px solid rgb(148 163 184 / 0.6);
  padding: 0.35rem 0.6rem;
  text-align: left;
  vertical-align: top;
}
.math-text :deep(th) {
  font-weight: 600;
  background: rgb(148 163 184 / 0.15);
}
.math-text :deep(svg) {
  max-width: 100%;
  height: auto;
}
</style>
