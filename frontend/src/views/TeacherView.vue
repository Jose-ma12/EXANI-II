<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Copy, Download, Plus, RefreshCw } from '@lucide/vue'
import { examService } from '../services/examService'
import { teacherService, type AreaOption, type Classroom, type Overview, type StudentRow } from '../services/teacherService'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import TeacherOverviewTab from '../components/teacher/TeacherOverviewTab.vue'
import TeacherStudentsTab from '../components/teacher/TeacherStudentsTab.vue'
import TeacherAssignmentsTab from '../components/teacher/TeacherAssignmentsTab.vue'
import StudentDetailDrawer from '../components/teacher/StudentDetailDrawer.vue'

const auth = useAuthStore()
const toast = useToastStore()

const classrooms = ref<Classroom[]>([])
const selectedId = ref<string>('')
const overview = ref<Overview | null>(null)
const tab = ref<'summary' | 'students' | 'assignments'>('summary')
const loadingList = ref(true)
const loadingOverview = ref(false)
const openStudent = ref<number | null>(null)
const areaOptions = ref<AreaOption[]>([])

const createOpen = ref(false)
const createForm = ref({ name: '', description: '' })
const creating = ref(false)

const selected = computed(() => classrooms.value.find((c) => c.id === selectedId.value) ?? null)

async function loadClassrooms(preferId?: string) {
  loadingList.value = true
  try {
    classrooms.value = (await teacherService.listClassrooms()).items
    const keep = preferId ?? selectedId.value
    selectedId.value = classrooms.value.some((c) => c.id === keep) ? keep : (classrooms.value[0]?.id ?? '')
  } catch (e: any) { toast.error(e?.message || 'No se pudieron cargar tus grupos.') }
  finally { loadingList.value = false }
}

async function loadOverview() {
  if (!selectedId.value) { overview.value = null; return }
  loadingOverview.value = true
  try { overview.value = await teacherService.overview(selectedId.value) }
  catch (e: any) { toast.error(e?.message || 'No se pudo cargar el resumen del grupo.') }
  finally { loadingOverview.value = false }
}

async function loadCatalog() {
  try {
    const cat = await examService.getCatalog()
    areaOptions.value = [
      ...(cat.areas || []).map((a: any) => ({ slug: a.slug, name: a.name, group: 'Áreas transversales' as const })),
      ...(cat.modules || []).map((a: any) => ({ slug: a.slug, name: a.name, group: 'Módulos' as const })),
      ...(cat.englishArea ? [{ slug: cat.englishArea.slug, name: cat.englishArea.name, group: 'Diagnóstico' as const }] : []),
    ]
  } catch { /* the assignment form shows no options */ }
}

watch(selectedId, () => { openStudent.value = null; loadOverview() })
onMounted(async () => { await Promise.all([loadClassrooms(), loadCatalog()]) })

async function createClassroom() {
  if (createForm.value.name.trim().length < 2) { toast.error('Escribe un nombre para el grupo.'); return }
  creating.value = true
  try {
    const { classroom } = await teacherService.createClassroom({ name: createForm.value.name.trim(), description: createForm.value.description.trim() })
    createForm.value = { name: '', description: '' }
    createOpen.value = false
    toast.success(`Grupo creado. Código de invitación: ${classroom.joinCode}`)
    await loadClassrooms(classroom.id)
  } catch (e: any) { toast.error(e?.message || 'No se pudo crear el grupo.') }
  finally { creating.value = false }
}

async function copyCode() {
  if (!selected.value) return
  try { await navigator.clipboard.writeText(selected.value.joinCode); toast.success('Código copiado.') }
  catch { toast.info(`Código: ${selected.value.joinCode}`) }
}

async function regenerate() {
  if (!selected.value || !confirm('El código actual dejará de funcionar. ¿Generar uno nuevo?')) return
  try {
    const { classroom } = await teacherService.updateClassroom(selected.value.id, { regenerateCode: true })
    Object.assign(selected.value, classroom)
    toast.success('Nuevo código generado.')
  } catch (e: any) { toast.error(e?.message || 'No se pudo regenerar el código.') }
}

async function toggleArchived() {
  if (!selected.value) return
  const next = !selected.value.isActive
  if (!next && !confirm('Al archivar el grupo nadie más podrá unirse. Los datos se conservan. ¿Continuar?')) return
  try {
    const { classroom } = await teacherService.updateClassroom(selected.value.id, { isActive: next })
    Object.assign(selected.value, classroom)
    toast.success(next ? 'Grupo reactivado.' : 'Grupo archivado.')
  } catch (e: any) { toast.error(e?.message || 'No se pudo actualizar el grupo.') }
}

async function removeStudent(s: StudentRow) {
  if (!selected.value || !confirm(`¿Retirar a ${s.name} del grupo? Su cuenta y sus intentos se conservan.`)) return
  try {
    await teacherService.removeStudent(selected.value.id, s.id)
    toast.success('Alumno retirado del grupo.')
    await Promise.all([loadOverview(), loadClassrooms()])
  } catch (e: any) { toast.error(e?.message || 'No se pudo retirar al alumno.') }
}
</script>

<template>
  <main class="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8">
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">Panel docente</p>
        <h1 class="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">Seguimiento de mis grupos</h1>
      </div>
      <button type="button" class="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800" @click="createOpen = !createOpen">
        <Plus class="h-4 w-4" />{{ createOpen ? 'Cancelar' : 'Nuevo grupo' }}
      </button>
    </div>

    <form v-if="createOpen" class="card mb-6 grid gap-3 p-5 sm:grid-cols-[1fr_1fr_auto] sm:items-end" @submit.prevent="createClassroom">
      <label class="block text-sm"><span class="mb-1 block font-medium">Nombre del grupo</span><input v-model="createForm.name" maxlength="120" class="field" placeholder="Ej. 6.º A · Preparación EXANI-II" /></label>
      <label class="block text-sm"><span class="mb-1 block font-medium">Descripción (opcional)</span><input v-model="createForm.description" maxlength="500" class="field" placeholder="Turno, sede o generación" /></label>
      <button type="submit" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60" :disabled="creating">{{ creating ? 'Creando…' : 'Crear grupo' }}</button>
    </form>

    <p v-if="loadingList && !classrooms.length" class="text-sm text-slate-500">Cargando grupos…</p>

    <section v-else-if="!classrooms.length" class="card p-8 text-center">
      <p class="text-lg font-semibold text-slate-900 dark:text-slate-100">Crea tu primer grupo</p>
      <p class="mx-auto mt-1 max-w-md text-sm text-slate-600 dark:text-slate-300">Cada grupo tiene un código de invitación de 8 caracteres. Tus alumnos lo escriben en «Mi grupo» y verás aquí su avance, sus áreas débiles y sus simulacros.</p>
      <button type="button" class="mt-4 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800" @click="createOpen = true">Nuevo grupo</button>
    </section>

    <template v-else>
      <section class="card mb-6 flex flex-wrap items-center gap-3 p-4">
        <label class="flex min-w-[220px] flex-1 items-center gap-2 text-sm">
          <span class="sr-only">Grupo</span>
          <select v-model="selectedId" class="field" aria-label="Seleccionar grupo">
            <option v-for="c in classrooms" :key="c.id" :value="c.id">{{ c.name }}{{ c.isActive ? '' : ' (archivado)' }}{{ auth.isAdmin && c.teacherName ? ` · ${c.teacherName}` : '' }}</option>
          </select>
        </label>
        <div v-if="selected" class="flex flex-wrap items-center gap-2">
          <span class="text-xs text-slate-500 dark:text-slate-400">Código</span>
          <span class="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 font-mono text-sm font-bold tracking-[0.25em] text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-200">{{ selected.joinCode }}</span>
          <button type="button" class="icon-btn" title="Copiar código" aria-label="Copiar código de invitación" @click="copyCode"><Copy class="h-4 w-4" /></button>
          <button type="button" class="icon-btn" title="Regenerar código" aria-label="Regenerar código de invitación" @click="regenerate"><RefreshCw class="h-4 w-4" /></button>
          <a :href="teacherService.exportUrl(selected.id)" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800" download><Download class="h-4 w-4" />Exportar CSV</a>
          <button type="button" class="text-xs text-slate-500 hover:underline dark:text-slate-400" @click="toggleArchived">{{ selected.isActive ? 'Archivar' : 'Reactivar' }}</button>
        </div>
      </section>

      <nav class="mb-5 flex gap-1 overflow-x-auto border-b border-slate-200 dark:border-slate-800" aria-label="Secciones del grupo">
        <button v-for="t in ([['summary','Resumen'],['students','Alumnos'],['assignments','Prácticas asignadas']] as const)" :key="t[0]" type="button"
          class="-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium transition"
          :class="tab === t[0] ? 'border-teal-600 text-slate-900 dark:border-teal-400 dark:text-white' : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'"
          @click="tab = t[0]">{{ t[1] }}<span v-if="t[0] === 'students' && overview" class="ml-1.5 text-xs text-slate-400">{{ overview.students.length }}</span></button>
      </nav>

      <p v-if="loadingOverview && !overview" class="text-sm text-slate-500">Cargando datos del grupo…</p>
      <template v-else-if="overview && selected">
        <TeacherOverviewTab v-if="tab === 'summary'" :overview="overview" />
        <TeacherStudentsTab v-else-if="tab === 'students'" :students="overview.students" :join-code="selected.joinCode" @open="openStudent = $event" @remove="removeStudent" />
        <TeacherAssignmentsTab v-else :classroom-id="selected.id" :area-options="areaOptions" />
      </template>
    </template>

    <StudentDetailDrawer v-if="openStudent !== null && selected" :classroom-id="selected.id" :student-id="openStudent" @close="openStudent = null" />
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100; }
.icon-btn { @apply inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700; }
</style>
