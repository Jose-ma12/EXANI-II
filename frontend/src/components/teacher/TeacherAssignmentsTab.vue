<script setup lang="ts">
import { isPastDue, mexicoToday } from '../../utils/dueDate'
import { askConfirm } from '../../utils/dialog'
import { computed, onMounted, ref, watch } from 'vue'
import { teacherService, type AreaOption, type AssignmentWithProgress } from '../../services/teacherService'
import { useToastStore } from '../../stores/toastStore'
import { fmtDate, fmtPercent, MODE_LABELS } from '../../utils/format'

const props = defineProps<{ classroomId: string; areaOptions: AreaOption[] }>()
const toast = useToastStore()

const items = ref<AssignmentWithProgress[]>([])
const loading = ref(false)
const expanded = ref<string | null>(null)
const formOpen = ref(false)
const saving = ref(false)
const form = ref({ title: '', description: '', mode: 'practice' as 'practice' | 'full', slugs: [] as string[], includeEnglish: false, dueDate: '' })

const groups = computed(() => {
  const out: Record<string, AreaOption[]> = {}
  for (const o of props.areaOptions) {
    // Full simulations take disciplinary modules only (transversal areas are always included)
    if (form.value.mode === 'full' && o.group !== 'Módulos') continue
    ;(out[o.group] ??= []).push(o)
  }
  return out
})
const nameOf = (slug: string) => props.areaOptions.find((o) => o.slug === slug)?.name ?? slug

async function load() {
  loading.value = true
  try { items.value = (await teacherService.listAssignments(props.classroomId)).items }
  catch (e: any) { toast.error(e?.message || 'No se pudieron cargar las prácticas.') }
  finally { loading.value = false }
}
onMounted(load)
watch(() => props.classroomId, load)
watch(() => form.value.mode, () => { form.value.slugs = [] })

function toggleSlug(slug: string) {
  const s = form.value.slugs
  form.value.slugs = s.includes(slug) ? s.filter((x) => x !== slug) : [...s, slug]
}

async function create() {
  if (form.value.title.trim().length < 2 || form.value.slugs.length === 0) {
    toast.error('Escribe un título y elige al menos un área o módulo.')
    return
  }
  if (form.value.dueDate && isPastDue(form.value.dueDate)) {
    toast.error('La fecha límite no puede ser anterior a hoy.')
    return
  }
  saving.value = true
  try {
    await teacherService.createAssignment(props.classroomId, {
      title: form.value.title.trim(),
      description: form.value.description.trim(),
      config: { mode: form.value.mode, selectedModuleSlugs: form.value.slugs, includeEnglish: form.value.includeEnglish },
      dueDate: form.value.dueDate || null,
    })
    toast.success('Práctica asignada al grupo.')
    form.value = { title: '', description: '', mode: 'practice', slugs: [], includeEnglish: false, dueDate: '' }
    formOpen.value = false
    await load()
  } catch (e: any) { toast.error(e?.message || 'No se pudo crear la práctica.') }
  finally { saving.value = false }
}

async function toggleActive(a: AssignmentWithProgress) {
  try { await teacherService.updateAssignment(props.classroomId, a.id, { isActive: !a.isActive }); await load() }
  catch (e: any) { toast.error(e?.message || 'No se pudo actualizar.') }
}

async function remove(a: AssignmentWithProgress) {
  if (!(await askConfirm(`¿Eliminar la práctica «${a.title}»? Los intentos de los alumnos se conservan.`))) return
  try { await teacherService.deleteAssignment(props.classroomId, a.id); await load() }
  catch (e: any) { toast.error(e?.message || 'No se pudo eliminar.') }
}
</script>

<template>
  <div class="space-y-5">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <p class="text-sm text-slate-600 dark:text-slate-300">Asigna prácticas al grupo; se marcan como completadas cuando el alumno termina un intento con esa configuración.</p>
      <button type="button" class="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="formOpen = !formOpen">{{ formOpen ? 'Cancelar' : 'Nueva práctica' }}</button>
    </div>

    <form v-if="formOpen" class="card space-y-4 p-5" @submit.prevent="create">
      <div class="grid gap-3 sm:grid-cols-2">
        <label class="block text-sm"><span class="mb-1 block font-medium">Título</span><input v-model="form.title" maxlength="160" class="field" placeholder="Ej. Repaso de cálculo diferencial" /></label>
        <label class="block text-sm"><span class="mb-1 block font-medium">Fecha límite (opcional)</span><input v-model="form.dueDate" type="date" :min="mexicoToday()" class="field" /></label>
      </div>
      <label class="block text-sm"><span class="mb-1 block font-medium">Indicaciones (opcional)</span><textarea v-model="form.description" rows="2" maxlength="1000" class="field"></textarea></label>
      <div class="flex flex-wrap items-center gap-4 text-sm">
        <span class="font-medium">Modo</span>
        <label class="inline-flex items-center gap-1.5"><input v-model="form.mode" type="radio" value="practice" class="accent-brand-700" /> Práctica por área o módulo</label>
        <label class="inline-flex items-center gap-1.5"><input v-model="form.mode" type="radio" value="full" class="accent-brand-700" /> Simulacro completo</label>
        <label class="inline-flex items-center gap-1.5"><input v-model="form.includeEnglish" type="checkbox" class="accent-brand-700" /> Incluir inglés diagnóstico</label>
      </div>
      <div v-for="(opts, group) in groups" :key="group">
        <p class="mb-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{{ group }}</p>
        <div class="flex flex-wrap gap-2">
          <button v-for="o in opts" :key="o.slug" type="button" class="rounded-full border px-3 py-1 text-xs transition"
            :class="form.slugs.includes(o.slug) ? 'border-brand-700 bg-brand-700 text-on-primary' : 'border-slate-300 text-slate-700 hover:border-brand-600 dark:border-slate-700 dark:text-slate-200'"
            :aria-pressed="form.slugs.includes(o.slug)" @click="toggleSlug(o.slug)">{{ o.name }}</button>
        </div>
      </div>
      <p v-if="form.mode === 'full'" class="text-xs text-amber-700 dark:text-amber-300">Simulacro completo: elige 2 módulos específicos, Premedicina sola o los dos módulos generales juntos.</p>
      <div class="flex justify-end"><button type="submit" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:opacity-60" :disabled="saving">{{ saving ? 'Guardando…' : 'Asignar al grupo' }}</button></div>
    </form>

    <p v-if="loading && !items.length" class="text-sm text-slate-500">Cargando prácticas…</p>
    <div v-else-if="!items.length" class="card p-8 text-center text-sm text-slate-600 dark:text-slate-300">Aún no has asignado prácticas a este grupo.</div>

    <div v-for="a in items" :key="a.id" class="card p-4 sm:p-5" :class="a.isActive ? '' : 'opacity-70'">
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="font-semibold text-slate-900 dark:text-slate-100">{{ a.title }} <span v-if="!a.isActive" class="ml-1 text-xs font-normal text-slate-500">(pausada)</span></p>
          <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {{ MODE_LABELS[a.config.mode] }} · {{ a.config.selectedModuleSlugs.map(nameOf).join(', ') }}<template v-if="a.config.includeEnglish"> · con inglés</template>
            <template v-if="a.dueDate"> · fecha límite {{ fmtDate(a.dueDate) }}</template>
            <span v-if="a.isOverdue ?? isPastDue(a.dueDate)" class="ml-1 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">Vencida</span>
          </p>
          <p v-if="a.description" class="mt-1 text-sm text-slate-600 dark:text-slate-300">{{ a.description }}</p>
        </div>
        <div class="text-right">
          <p class="text-lg font-bold tabular-nums text-brand-700 dark:text-brand-400">{{ a.completedCount }}/{{ a.totalStudents }}</p>
          <p class="text-[11px] text-slate-500">completaron</p>
        </div>
      </div>
      <div class="mt-3 flex flex-wrap gap-3 text-xs">
        <button type="button" class="font-medium text-brand-700 hover:underline dark:text-brand-400" @click="expanded = expanded === a.id ? null : a.id">{{ expanded === a.id ? 'Ocultar alumnos' : 'Ver quién la completó' }}</button>
        <button type="button" class="text-slate-600 hover:underline dark:text-slate-300" @click="toggleActive(a)">{{ a.isActive ? 'Pausar' : 'Reactivar' }}</button>
        <button type="button" class="text-rose-700 hover:underline dark:text-rose-300" @click="remove(a)">Eliminar</button>
      </div>
      <table v-if="expanded === a.id" class="mt-3 min-w-full text-left text-sm">
        <tbody>
          <tr v-for="s in a.students" :key="s.studentId" class="border-t border-slate-100 dark:border-slate-800">
            <td class="py-1.5 pr-3">{{ s.name }}</td>
            <td class="py-1.5 pr-3"><span :class="s.completed ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'">{{ s.completed ? 'Completada' : 'Pendiente' }}</span></td>
            <td class="py-1.5 tabular-nums">{{ s.completed ? fmtPercent(s.bestPercent) : '' }}</td>
          </tr>
          <tr v-if="!a.students.length"><td class="py-2 text-slate-500">Sin alumnos inscritos.</td></tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100; }
</style>
