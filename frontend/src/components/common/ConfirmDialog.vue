<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { answerDialog, dialogState } from '../../utils/dialog'

const route = useRoute()
const first = ref<HTMLButtonElement | null>(null)
const panel = ref<HTMLElement | null>(null)
let previousFocus: HTMLElement | null = null

watch(() => dialogState.open, async (open) => {
  if (open) {
    previousFocus = document.activeElement as HTMLElement | null
    await nextTick()
    // The first button is the safe one (Cancelar)
    first.value?.focus()
  } else previousFocus?.focus()
})
watch(() => route.fullPath, () => answerDialog(false))

function onKeydown(e: KeyboardEvent) {
  if (!dialogState.open) return
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); answerDialog(false); return }
  if (e.key === 'Tab') {
    const items = [...(panel.value?.querySelectorAll('button') ?? [])]
    const next = (items.indexOf(document.activeElement as HTMLButtonElement) + (e.shiftKey ? -1 : 1) + items.length) % items.length
    e.preventDefault()
    items[next]?.focus()
  }
}
onMounted(() => { dialogState.hosted = true; window.addEventListener('keydown', onKeydown, true) })
onBeforeUnmount(() => { answerDialog(false); dialogState.hosted = false; window.removeEventListener('keydown', onKeydown, true) })
</script>

<template>
  <div v-if="dialogState.open" class="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4" @click.self="answerDialog(false)">
    <div ref="panel" role="alertdialog" aria-modal="true" aria-labelledby="confirm-dialog-text" class="w-full max-w-md rounded-2xl border border-border-subtle bg-surface p-5 shadow-xl">
      <p id="confirm-dialog-text" class="whitespace-pre-line text-sm text-text-primary">{{ dialogState.message }}</p>
      <div class="mt-5 flex justify-end gap-2">
        <button v-if="!dialogState.notice" ref="first" type="button" class="rounded-lg border border-border-subtle px-4 py-2 text-sm font-medium text-text-primary hover:bg-surface-muted" @click="answerDialog(false)">Cancelar</button>
        <button :ref="(el) => { if (dialogState.notice) first = el as HTMLButtonElement }" type="button" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="answerDialog(true)">{{ dialogState.notice ? 'Entendido' : 'Continuar' }}</button>
      </div>
    </div>
  </div>
</template>
