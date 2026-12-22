<script setup lang="ts">
import { ref } from 'vue'
import { Eye, EyeOff, TriangleAlert } from '@lucide/vue'

withDefaults(defineProps<{
  id: string
  label: string
  autocomplete?: string
  minlength?: number
  hint?: string
  invalid?: boolean
}>(), { autocomplete: 'current-password', minlength: undefined, hint: '', invalid: false })

const model = defineModel<string>({ required: true })
const visible = ref(false)
const capsLock = ref(false)

function trackCaps(e: KeyboardEvent | MouseEvent) {
  capsLock.value = e.getModifierState?.('CapsLock') ?? false
}
</script>

<template>
  <div>
    <label :for="id" class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">{{ label }}</label>
    <div class="relative">
      <input
        :id="id"
        v-model="model"
        :type="visible ? 'text' : 'password'"
        :autocomplete="autocomplete"
        :minlength="minlength"
        :aria-invalid="invalid || undefined"
        :aria-describedby="`${id}-help`"
        required
        class="w-full rounded-lg border bg-white py-2.5 pl-3 pr-11 text-sm text-slate-900 outline-none transition focus:ring-2 dark:bg-slate-950 dark:text-slate-100"
        :class="invalid
          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100 dark:border-rose-700 dark:focus:ring-rose-900/40'
          : 'border-border-subtle focus:border-brand-500 focus:ring-brand-100 dark:border-border-subtle dark:focus:ring-brand-900/40 light:border-[rgba(180,122,25,0.55)] light:focus:border-brand-navy light:focus:ring-brand-bright/40'"
        @keydown="trackCaps"
        @keyup="trackCaps"
        @mousedown="trackCaps"
        @blur="capsLock = false"
      />
      <button
        type="button"
        class="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-lg text-slate-500 hover:text-slate-800 focus-visible:outline-2 focus-visible:outline-brand-600 dark:text-slate-400 dark:hover:text-slate-100"
        :aria-label="visible ? 'Ocultar contraseña' : 'Mostrar contraseña'"
        :aria-pressed="visible"
        @click="visible = !visible"
      >
        <EyeOff v-if="visible" class="h-4 w-4" />
        <Eye v-else class="h-4 w-4" />
      </button>
    </div>
    <div :id="`${id}-help`" aria-live="polite">
      <p v-if="capsLock" class="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
        <TriangleAlert class="h-3.5 w-3.5" /> Bloq Mayús está activado.
      </p>
      <p v-else-if="hint" class="mt-1.5 text-xs text-slate-500 dark:text-slate-400">{{ hint }}</p>
    </div>
  </div>
</template>
