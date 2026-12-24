<script setup lang="ts">
import { isPastDue } from '../utils/dueDate'
import { askConfirm } from '../utils/dialog'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { classService, type MyAssignment, type MyClassroom, type MyFeedback } from '../services/classService'
import { useExamStore } from '../stores/examStore'
import { useToastStore } from '../stores/toastStore'
import { fmtDate, fmtPercent, MODE_LABELS } from '../utils/format'
import { askReplaceActive } from '../utils/confirmReplace'

const router = useRouter()
const exam = useExamStore()
const toast = useToastStore()

const classrooms = ref<MyClassroom[]>([])
const assignments = ref<MyAssignment[]>([])
const feedback = ref<MyFeedback[]>([])
const loading = ref(true)
const code = ref('')
const joining = ref(false)
const starting = ref('')

async function load() {
  loading.value = true
  try {
    const [c, a, f] = await Promise.all([classService.classrooms(), classService.assignments(), classService.feedback()])
    classrooms.value = c.items
    assignments.value = a.items
    feedback.value = f.items
  } catch (e: any) { toast.error(e?.message || 'No se pudo cargar tu grupo.') }
  finally { loading.value = false }
}
onMounted(load)

async function join() {
  if (!code.value.trim()) return
  joining.value = true
  try {
    const res = await classService.join(code.value)
    toast.success(res.alreadyMember ? `Ya formas parte de «${res.classroom.name}».` : `Te uniste a «${res.classroom.name}».`)
    code.value = ''
    await load()
  } catch (e: any) { toast.error(e?.message || 'No se pudo unir al grupo.') }
  finally { joining.value = false }
}

async function leave(c: MyClassroom) {
  if (!(await askConfirm(`¿Salir de «${c.name}»? Tu historial de intentos se conserva.`))) return
  try { await classService.leave(c.id); toast.success('Saliste del grupo.'); await load() }
  catch (e: any) { toast.error(e?.message || 'No se pudo salir del grupo.') }
}

async function start(a: MyAssignment) {
  if (!(await askReplaceActive(exam.hasActiveAttempt))) return
  starting.value = a.id
  try {
    await exam.startAssignment(a.config, a.id)
    await router.push('/examen')
  } catch (e: any) { toast.error(e?.message || 'No se pudo iniciar la práctica.') }
  finally { starting.value = '' }
}
</script>

<template>
  <main class="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8">
    <div class="mb-6">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Mi grupo</p>
      <h1 class="mt-1 text-2xl font-bold text-text-primary dark:text-text-primary">Grupo y prácticas asignadas</h1>
    </div>

    <section class="card p-5">
      <h2 class="text-sm font-semibold text-text-primary dark:text-text-primary">Unirme a un grupo</h2>
      <p class="mt-0.5 text-xs text-slate-500 dark:text-text-secondary">Escribe el código de 8 caracteres que te dio tu docente.</p>
      <form class="mt-3 flex flex-wrap gap-2" @submit.prevent="join">
        <input v-model="code" maxlength="20" autocomplete="off" spellcheck="false" placeholder="Ej. K7MP Q2XR" aria-label="Código de grupo"
          class="field max-w-[220px] font-mono uppercase tracking-[0.2em]" />
        <button type="submit" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:opacity-60" :disabled="joining || !code.trim()">{{ joining ? 'Uniendo…' : 'Unirme' }}</button>
      </form>
      <ul v-if="classrooms.length" class="mt-4 divide-y divide-slate-100 text-sm dark:divide-slate-800">
        <li v-for="c in classrooms" :key="c.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
          <div><p class="font-medium text-text-primary dark:text-text-primary">{{ c.name }}</p><p class="text-xs text-slate-500">{{ c.teacherName }} · desde {{ fmtDate(c.joinedAt) }}</p></div>
          <button type="button" class="text-xs text-slate-500 hover:text-rose-700 dark:text-text-secondary dark:hover:text-rose-300" @click="leave(c)">Salir del grupo</button>
        </li>
      </ul>
    </section>

    <p v-if="loading" class="mt-6 text-sm text-slate-500">Cargando…</p>
    <template v-else>
      <section class="mt-6">
        <h2 class="mb-3 text-sm font-semibold text-text-primary dark:text-text-primary">Prácticas asignadas</h2>
        <div v-if="!assignments.length" class="card p-6 text-center text-sm text-slate-600 dark:text-slate-300">
          {{ classrooms.length ? 'Tu docente aún no asigna prácticas.' : 'Cuando te unas a un grupo, aquí aparecerán las prácticas de tu docente.' }}
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <article v-for="a in assignments" :key="a.id" class="card flex flex-col p-4">
            <div class="flex items-start justify-between gap-2">
              <p class="font-semibold text-text-primary dark:text-text-primary">{{ a.title }}</p>
              <span class="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium"
                :class="a.status === 'completada' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'">
                {{ a.status === 'completada' ? `Completada · ${fmtPercent(a.bestPercent)}` : 'Pendiente' }}
              </span>
            </div>
            <p class="mt-0.5 text-xs text-slate-500 dark:text-text-secondary">{{ a.classroomName }} · {{ MODE_LABELS[a.config.mode] }}<template v-if="a.dueDate"> · entrega {{ fmtDate(a.dueDate) }}</template>
              <!-- Still open: an overdue practice can be completed, the label only tells it is late -->
              <span v-if="a.status !== 'completada' && (a.isOverdue ?? isPastDue(a.dueDate))" class="ml-1 rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">Vencida</span></p>
            <p v-if="a.description" class="mt-2 text-sm text-slate-600 dark:text-slate-300">{{ a.description }}</p>
            <div class="mt-auto pt-3">
              <button type="button" class="rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-60"
                :class="a.status === 'completada' ? 'border border-border-subtle text-slate-700 hover:bg-app dark:border-border-subtle dark:text-slate-200 dark:hover:bg-slate-800' : 'bg-brand-700 text-on-primary hover:bg-brand-800'"
                :disabled="starting === a.id" @click="start(a)">{{ starting === a.id ? 'Preparando…' : a.status === 'completada' ? 'Practicar de nuevo' : 'Iniciar práctica' }}</button>
            </div>
          </article>
        </div>
      </section>

      <section class="mt-6">
        <h2 class="mb-3 text-sm font-semibold text-text-primary dark:text-text-primary">Retroalimentación de mi docente</h2>
        <div v-if="!feedback.length" class="card p-6 text-center text-sm text-slate-600 dark:text-slate-300">Aún no tienes mensajes de tu docente.</div>
        <ul v-else class="space-y-3">
          <li v-for="f in feedback" :key="f.id" class="card p-4">
            <p class="whitespace-pre-line text-sm text-slate-800 dark:text-slate-200">{{ f.content }}</p>
            <p class="mt-2 text-xs text-slate-500">{{ f.teacherName }} · {{ f.classroomName }} · {{ fmtDate(f.createdAt, true) }}</p>
          </li>
        </ul>
      </section>
    </template>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-border-subtle dark:bg-surface; }
.field { @apply w-full rounded-lg border border-border-subtle bg-white px-3 py-2 text-sm text-text-primary outline-none focus:border-brand-500 dark:border-border-subtle dark:bg-slate-950 dark:text-text-primary; }
</style>
