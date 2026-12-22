<script setup lang="ts">
import { ref, watch } from 'vue'
import { examService } from '../../services/examService'
import { useToastStore } from '../../stores/toastStore'

const props = defineProps<{ open: boolean; questionId: string; attemptId?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'submitted'): void }>()

const toast = useToastStore()
const reason = ref('Reactivo confuso o ambiguo')
const notes = ref('')
const sending = ref(false)

const reasons = [
  'Reactivo confuso o ambiguo',
  'La respuesta correcta parece incorrecta',
  'Error de redacción u ortografía',
  'Imagen o fórmula no se ve bien',
  'El contenido no corresponde al tema',
  'Otro',
]

watch(() => props.open, (v) => {
  if (v) { reason.value = reasons[0]; notes.value = '' }
})

async function submit() {
  if (!props.questionId) return
  sending.value = true
  try {
    await examService.reportQuestion({ questionId: props.questionId, attemptId: props.attemptId, reason: reason.value, notes: notes.value.trim() })
    toast.success('Reporte enviado. Gracias.')
    emit('submitted')
    emit('close')
  } catch (e: any) {
    toast.error(e?.message || 'No se pudo enviar el reporte.')
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/50 p-4" @click.self="emit('close')">
    <div class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h3 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Reportar reactivo</h3>
          <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Describe el problema. El equipo lo revisará en el panel de administración.</p>
        </div>
        <button class="text-sm text-slate-500 hover:text-slate-800 dark:hover:text-slate-200" @click="emit('close')">Cerrar</button>
      </div>
      <div class="mt-4 space-y-4">
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Motivo</span>
          <select v-model="reason" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100">
            <option v-for="r in reasons" :key="r" :value="r">{{ r }}</option>
          </select>
        </label>
        <label class="block">
          <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Notas (opcional)</span>
          <textarea v-model="notes" rows="4" maxlength="2000" class="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100" placeholder="¿Qué observaste?" />
        </label>
      </div>
      <div class="mt-5 flex justify-end gap-2">
        <button class="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" @click="emit('close')">Cancelar</button>
        <button :disabled="sending" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:opacity-60" @click="submit">
          {{ sending ? 'Enviando...' : 'Enviar reporte' }}
        </button>
      </div>
    </div>
  </div>
</template>