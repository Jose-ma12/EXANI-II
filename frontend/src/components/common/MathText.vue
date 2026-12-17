<script setup lang="ts">
import { computed } from 'vue'
import katex from 'katex'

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
  // bold **text**
  let out = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  // underline __text__
  out = out.replace(/__(.+?)__/g, '<u>$1</u>')
  // italic *text* (simple)
  out = out.replace(/(^|[^\*])\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '$1<em>$2</em>')
  // line breaks
  out = out.replace(/\n/g, '<br />')
  return out
}

function renderWithKatex(raw: string): string {
  const escaped = escapeHtml(raw)
  // Extract math segments first to avoid markdown mangling them.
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
      // avoid matching $$ again and avoid empty
      if (end !== -1 && end > i + 1) {
        const content = escaped.slice(i + 1, end)
        // Heuristic: skip if contains newline for inline
        segments.push({ type: 'math', content, display: false })
        i = end + 1
        continue
      }
    }
    // read until next $
    let next = escaped.indexOf('$', i)
    if (next === -1) next = escaped.length
    if (next === i) {
      // lone dollar sign, treat as text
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
      // unescape HTML entities for KaTeX input (we escaped earlier)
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

const rendered = computed(() => renderWithKatex(props.text || ''))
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
</style>
