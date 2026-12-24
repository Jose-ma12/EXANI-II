<script setup lang="ts">
import { askConfirm } from '../utils/dialog'
const STATUS_LABELS: Record<string, string> = { active: 'Activo', draft: 'Borrador', pilot: 'Piloto', archived: 'Archivado', open: 'Abierto', resolved: 'Resuelto', dismissed: 'Descartado' }
import { onMounted, ref, computed } from 'vue'
import { adminService } from '../services/adminService'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import MathText from '../components/common/MathText.vue'
import { fieldErrorsFrom } from '../utils/fieldErrors'
import { reportReasonLabel } from '../utils/reportReasons'

const auth = useAuthStore()
const toast = useToastStore()
const tab = ref<'coverage'|'questions'|'passages'|'import'|'reports'|'users'>('coverage')
const loading = ref(false)
const stats = ref<any>(null)
const questions = ref<any[]>([])
const qPage = ref(1)
const qTotalPages = ref(1)
const qSearch = ref('')
const qArea = ref('')
const qStatus = ref('')
const passages = ref<any[]>([])
const reports = ref<any[]>([])
const reportStatus = ref('open')
const users = ref<any[]>([])
const userSearch = ref('')
// Changing a role, the status or a password reloads the same page
const uPage = ref(1)
const uTotalPages = ref(1)
// Temporary password of the last reset: shown once, never stored or fetched again
const tempPassword = ref<{ name: string; email: string; password: string; expiresAt: number } | null>(null)
const resettingId = ref<number | null>(null)

const editorOpen = ref(false)
const editor = ref<any>(null)
const saving = ref(false)
const uploadBusy = ref(false)

const passageEditor = ref<any>(null)
const passageOpen = ref(false)

// Field path -> reason, shown next to the field after a failed save ('' collects problems without a field)
const qErrors = ref<Record<string, string>>({})
const pErrors = ref<Record<string, string>>({})
const QUESTION_FIELDS = ['slug', 'areaSlug', 'subareaSlug', 'topic', 'passageSlug', 'status', 'prompt', 'imageUrl', 'options']
const otherErrors = (errors: Record<string, string>, known: string[]) =>
  Object.entries(errors).filter(([path]) => !known.includes(path) && !/^options\.\d+\.(text|explanation)$/.test(path)).map(([, msg]) => msg)
const INVALID_FIELDS = 'Revisa los campos marcados en el formulario.'

const importText = ref('{"questions": []}')
const importResult = ref<any>(null)

async function loadStats() { stats.value = await adminService.stats() }
async function loadQuestions() {
  const res = await adminService.listQuestions({ page: qPage.value, pageSize: 20, search: qSearch.value || undefined, areaSlug: qArea.value || undefined, status: qStatus.value || undefined })
  questions.value = res.items; qTotalPages.value = res.totalPages
}
async function loadPassages() { const res = await adminService.listPassages(); passages.value = res.items }
async function loadReports() { const res = await adminService.listReports(reportStatus.value || undefined); reports.value = res.items }
async function loadUsers() {
  if (!auth.isAdmin) return
  const res = await adminService.listUsers({ q: userSearch.value.trim() || undefined, page: uPage.value, pageSize: 100 })
  users.value = res.items; uTotalPages.value = res.totalPages ?? 1
}
async function searchUsers() { uPage.value = 1; await loadUsers() }
async function goToUserPage(n: number) {
  uPage.value = Math.min(Math.max(1, n), uTotalPages.value)
  try { await loadUsers() } catch (e: unknown) { toast.error(e instanceof Error && e.message ? e.message : 'Error al cargar.') }
}

async function refresh() {
  loading.value = true
  try {
    if (tab.value === 'coverage') await loadStats()
    if (tab.value === 'questions') { await loadStats(); await loadQuestions() }
    if (tab.value === 'passages') await loadPassages()
    if (tab.value === 'reports') await loadReports()
    if (tab.value === 'users') await loadUsers()
  } catch (e: any) { toast.error(e?.message || 'Error al cargar.') }
  finally { loading.value = false }
}
onMounted(refresh)

// En producción el servidor no guarda archivos: se muestra un aviso junto al control de imagen
const uploadNotice = ref<string | null>(null)
onMounted(async () => {
  try { const s = await adminService.uploadStatus(); uploadNotice.value = s.enabled ? null : s.message } catch { /* sin aviso */ }
})

function emptyQuestion() {
  return { slug:'', areaSlug:'matematica', subareaSlug:'comprension-matematica', topic:'', passageSlug:'', prompt:'', imageUrl:'', difficulty:'medium', status:'draft',
    // No option is marked: the author must choose the correct one before saving
    options:[{label:'A',text:'',isCorrect:false,explanation:''},{label:'B',text:'',isCorrect:false,explanation:''},{label:'C',text:'',isCorrect:false,explanation:''}] }
}
function openNewQuestion() { editor.value = emptyQuestion(); qErrors.value = {}; editorOpen.value = true }
async function editQuestion(slug: string) {
  try { const res = await adminService.getQuestion(slug); editor.value = { ...res.question, originalSlug: res.question.slug, passageSlug: res.question.passageSlug || '', imageUrl: res.question.imageUrl || '' }; qErrors.value = {}; editorOpen.value = true }
  catch(e:any){ toast.error(e?.message || 'No se pudo cargar la pregunta.') }
}
async function saveQuestion() {
  if (!editor.value) return
  qErrors.value = {}
  if (!editor.value.options.some((o: any) => o.isCorrect)) {
    qErrors.value = { options: 'Elige cuál de las tres opciones es la correcta.' }
    toast.error(INVALID_FIELDS)
    return
  }
  saving.value = true
  try {
    const { id, originalSlug, areaName, subareaName, passageId, ...rest } = editor.value
    const payload = { ...rest, imageUrl: rest.imageUrl || null, passageSlug: rest.passageSlug || null }
    // the PUT path uses the slug the question had when it was opened, so renaming works
    if (id) await adminService.updateQuestion(originalSlug || rest.slug, payload)
    else await adminService.createQuestion(payload)
    toast.success('Pregunta guardada.')
    editorOpen.value = false
    await loadQuestions(); await loadStats()
  } catch (e:any) {
    qErrors.value = fieldErrorsFrom(e)
    toast.error(Object.keys(qErrors.value).length ? INVALID_FIELDS : (e?.message || 'No se pudo guardar.'))
  }
  finally { saving.value = false }
}
async function archiveQuestion(slug: string) {
  if (!(await askConfirm(`¿Archivar ${slug}?`))) return
  try { await adminService.archiveQuestion(slug); toast.success('Pregunta archivada.'); await loadQuestions() } catch(e:any){ toast.error(e?.message||'Error') }
}
async function onUpload(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file || !editor.value) return
  uploadBusy.value = true
  try { const res = await adminService.uploadImage(file); editor.value.imageUrl = res.url; toast.success('Imagen subida.') }
  catch(e:any){ toast.error(e?.message || 'No se pudo subir la imagen.') }
  finally { uploadBusy.value = false; input.value = '' }
}

function openNewPassage() { passageEditor.value = { slug:'', title:'', text:'', areaSlug:'lectora' }; pErrors.value = {}; passageOpen.value = true }
function editPassage(p:any) { passageEditor.value = { ...p }; pErrors.value = {}; passageOpen.value = true }
async function savePassage() {
  if (!passageEditor.value) return
  pErrors.value = {}
  try {
    const p = passageEditor.value
    if (p.id) await adminService.updatePassage(p.originalSlug || p.slug, { slug:p.slug, title:p.title||null, text:p.text, areaSlug:p.areaSlug })
    else await adminService.createPassage({ slug:p.slug, title:p.title||null, text:p.text, areaSlug:p.areaSlug })
    toast.success('Lectura guardada.'); passageOpen.value=false; await loadPassages()
  } catch(e:any){
    pErrors.value = fieldErrorsFrom(e)
    toast.error(Object.keys(pErrors.value).length ? INVALID_FIELDS : (e?.message||'No se pudo guardar.'))
  }
}
async function deletePassage(slug:string){ if(!(await askConfirm(`¿Eliminar lectura ${slug}?`))) return; try{ await adminService.deletePassage(slug); toast.success('Lectura eliminada.'); await loadPassages() } catch(e:any){ toast.error(e?.message||'No se pudo eliminar.') } }

async function runImport() {
  try {
    const payload = JSON.parse(importText.value)
    importResult.value = await adminService.importQuestions(payload)
    toast.success('Importación procesada.')
    await loadStats()
  } catch (e:any) {
    // Rejected payloads list each problem with its path (questions.0.options.2.text) in Spanish
    importResult.value = e?.issues?.length ? { error: e.message, problemas: e.issues.map((i: any) => `${i.path}: ${i.message}`) } : null
    toast.error(e?.message || 'JSON inválido o error al importar.')
  }
}

async function setReportStatus(r:any, status:string) {
  try { await adminService.patchReport(r.id, { status, resolutionNotes: r.resolutionNotes || '' }); toast.success('Reporte actualizado.'); await loadReports(); await loadStats() }
  catch(e:any){ toast.error(e?.message||'No se pudo actualizar.') }
}

async function toggleUser(u:any) {
  try { await adminService.patchUser(u.id, { isActive: !u.isActive }); toast.success('Usuario actualizado.'); await loadUsers() }
  catch(e:any){ toast.error(e?.message||'No se pudo actualizar.') }
}
async function resetPassword(u:any) {
  if (!(await askConfirm(`¿Restablecer la contraseña de ${u.name} (${u.email})?\n\nSe cerrarán todas sus sesiones y deberá cambiarla al entrar. La contraseña temporal caduca en 24 horas y solo se mostrará una vez.`))) return
  resettingId.value = u.id
  try {
    const res = await adminService.resetUserPassword(u.id)
    tempPassword.value = { name: res.user.name, email: res.user.email, password: res.temporaryPassword, expiresAt: res.expiresAt }
    await loadUsers()
  } catch(e:any){ toast.error(e?.message||'No se pudo restablecer la contraseña.') }
  finally { resettingId.value = null }
}
async function copyTempPassword() {
  if (!tempPassword.value) return
  try { await navigator.clipboard.writeText(tempPassword.value.password); toast.success('Contraseña temporal copiada.') }
  catch { toast.error('No se pudo copiar; selecciónala y cópiala manualmente.') }
}
const fmtExpiry = (ts: number) => new Date(ts).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
async function changeRole(u:any, role:string) {
  // The server also refuses it; the select is disabled on your own row
  if (u.id === auth.user?.id) return
  try { await adminService.patchUserRole(u.id, role); toast.success('Rol actualizado.'); await loadUsers() }
  catch(e:any){ toast.error(e?.message||'No se pudo actualizar.'); await loadUsers() }
}

const areaOptions = computed(() => stats.value?.areas?.map((a:any)=>({slug:a.areaSlug,name:a.areaName})) || [])
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <div class="mb-6">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Administración</p>
      <h1 class="mt-1 text-2xl font-bold text-text-primary dark:text-slate-100">Panel</h1>
    </div>

    <div class="mb-4 flex flex-wrap gap-2">
      <button v-for="t in [['coverage','Cobertura'],['questions','Reactivos'],['passages','Lecturas compartidas'],['import','Importador JSON'],['reports','Reportes'],['users','Usuarios y roles']]" :key="t[0]"
        v-show="t[0] !== 'users' || auth.isAdmin"
        class="rounded-lg px-3 py-2 text-sm font-medium" :class="tab===t[0] ? 'bg-brand-700 text-on-primary' : 'bg-white text-slate-700 border border-border-subtle dark:bg-surface dark:text-text-primary dark:border-border-subtle'"
        @click="tab = t[0] as any; refresh()">{{ t[1] }}</button>
    </div>

    <section class="rounded-2xl border border-border-subtle bg-white p-5 shadow-sm dark:border-border-subtle dark:bg-surface">
      <div v-if="loading" class="py-8 text-center text-sm text-slate-500">Cargando...</div>

      <div v-else-if="tab==='coverage'">
        <div class="grid gap-4 sm:grid-cols-4">
          <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60"><p class="text-xs text-slate-500">Reactivos activos</p><p class="text-2xl font-bold">{{ stats?.totals?.activeQuestions ?? 0 }}</p></div>
          <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60"><p class="text-xs text-slate-500">Borradores</p><p class="text-2xl font-bold">{{ stats?.totals?.draftQuestions ?? 0 }}</p></div>
          <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60"><p class="text-xs text-slate-500">Reportes abiertos</p><p class="text-2xl font-bold">{{ stats?.totals?.openReports ?? 0 }}</p></div>
          <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60"><p class="text-xs text-slate-500">Usuarios</p><p class="text-2xl font-bold">{{ stats?.totals?.users ?? 0 }}</p></div>
        </div>
        <div class="mt-6 space-y-4">
          <div v-for="a in (stats?.areas || [])" :key="a.areaSlug" class="rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
            <div class="flex items-center justify-between gap-4"><p class="font-semibold text-text-primary dark:text-slate-100">{{ a.areaName }}</p><p class="text-sm text-slate-500 dark:text-text-secondary">{{ a.available }} disponibles / faltan {{ a.missing }}</p></div>
            <div class="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <div v-for="s in a.subareas" :key="s.subareaSlug" class="text-xs text-slate-600 dark:text-slate-300">
                <span>{{ s.subareaName }}:</span> <span class="font-medium">{{ s.available }}/{{ s.quota }}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-else-if="tab==='questions'">
        <div class="mb-4 flex flex-wrap items-center gap-2">
          <input v-model="qSearch" placeholder="Buscar por slug/prompt/tema" class="field max-w-xs" @keyup.enter="qPage=1; refresh()" />
          <select v-model="qArea" class="field max-w-[220px]"><option value="">Todas las áreas</option><option v-for="a in areaOptions" :key="a.slug" :value="a.slug">{{ a.name }}</option></select>
          <select v-model="qStatus" class="field max-w-[180px]"><option value="">Todos los estados</option><option value="active">Activo</option><option value="draft">Borrador</option><option value="pilot">Piloto</option><option value="archived">Archivado</option></select>
          <button class="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-border-subtle" @click="qPage=1; refresh()">Filtrar</button>
          <button class="ml-auto rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="openNewQuestion">Nuevo reactivo</button>
        </div>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead class="border-b border-border-subtle text-slate-500 dark:border-border-subtle"><tr><th class="py-2 pr-3">Slug</th><th class="py-2 pr-3">Área</th><th class="py-2 pr-3">Estado</th><th class="py-2 pr-3">Prompt</th><th class="py-2">Acciones</th></tr></thead>
            <tbody>
              <tr v-for="q in questions" :key="q.slug" class="border-b border-slate-100 align-top dark:border-border-subtle">
                <td class="py-2 pr-3 font-mono text-xs">{{ q.slug }}</td>
                <td class="py-2 pr-3">{{ q.areaName }}</td>
                <td class="py-2 pr-3">{{ STATUS_LABELS[q.status] ?? q.status }}</td>
                <td class="py-2 pr-3 max-w-md truncate">{{ q.prompt }}</td>
                <td class="py-2 whitespace-nowrap"><button class="mr-2 text-brand-700 dark:text-brand-400 hover:underline" @click="editQuestion(q.slug)">Editar</button><button class="text-rose-700 dark:text-rose-400 hover:underline" @click="archiveQuestion(q.slug)">Archivar</button></td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-3 flex items-center gap-2 text-sm"><button class="rounded border px-2 py-1 dark:border-border-subtle" :disabled="qPage<=1" @click="qPage--; refresh()">Anterior</button><span>Página {{ qPage }} / {{ qTotalPages }}</span><button class="rounded border px-2 py-1 dark:border-border-subtle" :disabled="qPage>=qTotalPages" @click="qPage++; refresh()">Siguiente</button></div>

        <div v-if="editorOpen && editor" class="mt-6 rounded-xl border border-brand-200 bg-brand-50/30 p-4 dark:border-brand-900/60 dark:bg-brand-950/10">
          <h3 class="font-semibold">Editor de reactivo</h3>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block text-sm"><span class="mb-1 block">Slug</span><input v-model="editor.slug" class="field" :aria-invalid="!!qErrors['slug']" /><p v-if="qErrors['slug']" class="field-error" role="alert">{{ qErrors['slug'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Área (slug)</span><input v-model="editor.areaSlug" class="field" :aria-invalid="!!qErrors['areaSlug']" /><p v-if="qErrors['areaSlug']" class="field-error" role="alert">{{ qErrors['areaSlug'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Subárea (slug)</span><input v-model="editor.subareaSlug" class="field" :aria-invalid="!!qErrors['subareaSlug']" /><p v-if="qErrors['subareaSlug']" class="field-error" role="alert">{{ qErrors['subareaSlug'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Tema</span><input v-model="editor.topic" class="field" :aria-invalid="!!qErrors['topic']" /><p v-if="qErrors['topic']" class="field-error" role="alert">{{ qErrors['topic'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Lectura compartida (slug, opcional)</span><input v-model="editor.passageSlug" class="field" :aria-invalid="!!qErrors['passageSlug']" /><p v-if="qErrors['passageSlug']" class="field-error" role="alert">{{ qErrors['passageSlug'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Estado</span><select v-model="editor.status" class="field"><option value="draft">Borrador</option><option value="active">Activo</option><option value="pilot">Piloto</option><option value="archived">Archivado</option></select><p v-if="qErrors['status']" class="field-error" role="alert">{{ qErrors['status'] }}</p></label>
          </div>
          <label class="mt-3 block text-sm"><span class="mb-1 block">Enunciado (admite $LaTeX$ y **negritas**)</span><textarea v-model="editor.prompt" rows="4" class="field" :aria-invalid="!!qErrors['prompt']"></textarea><p v-if="qErrors['prompt']" class="field-error" role="alert">{{ qErrors['prompt'] }}</p></label>
          <div class="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] items-end">
            <label class="block text-sm"><span class="mb-1 block">URL de imagen (opcional)</span><input v-model="editor.imageUrl" class="field" :aria-invalid="!!qErrors['imageUrl']" /><p v-if="qErrors['imageUrl']" class="field-error" role="alert">{{ qErrors['imageUrl'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Subir imagen</span><input type="file" accept="image/png,image/jpeg,image/webp" class="block text-sm" @change="onUpload" /></label>
          </div>
          <p v-if="uploadNotice" class="mt-1 text-xs text-amber-700 dark:text-amber-300">{{ uploadNotice }}</p>
          <div class="mt-4 space-y-3">
            <p v-if="qErrors['options']" class="field-error" role="alert">{{ qErrors['options'] }}</p>
            <div v-for="(opt, i) in editor.options" :key="opt.label" class="rounded-lg border border-border-subtle p-3 dark:border-border-subtle">
              <div class="flex items-center gap-3 text-sm"><span class="font-semibold">{{ opt.label }}</span><label class="inline-flex items-center gap-1"><input type="radio" name="correct" :checked="opt.isCorrect" @change="editor.options.forEach((o:any)=>o.isCorrect=false); opt.isCorrect=true" /> Correcta</label></div>
              <label class="mt-2 block text-sm"><span class="mb-1 block">Texto</span><textarea v-model="opt.text" rows="2" class="field" :aria-invalid="!!qErrors[`options.${i}.text`]"></textarea><p v-if="qErrors[`options.${i}.text`]" class="field-error" role="alert">{{ qErrors[`options.${i}.text`] }}</p></label>
              <label class="mt-2 block text-sm"><span class="mb-1 block">Explicación</span><textarea v-model="opt.explanation" rows="2" class="field" :aria-invalid="!!qErrors[`options.${i}.explanation`]"></textarea><p v-if="qErrors[`options.${i}.explanation`]" class="field-error" role="alert">{{ qErrors[`options.${i}.explanation`] }}</p></label>
            </div>
          </div>
          <div class="mt-4 rounded-lg border border-border-subtle bg-white p-3 dark:border-border-subtle dark:bg-surface">
            <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Vista previa</p>
            <MathText :text="editor.prompt || '—'" class="text-sm" />
            <img v-if="editor.imageUrl" :src="editor.imageUrl" alt="Imagen del reactivo" class="mt-3 max-h-64 rounded border border-border-subtle dark:border-border-subtle" />
            <ul class="mt-3 space-y-1 text-sm">
              <li v-for="opt in editor.options" :key="opt.label" class="flex gap-2" :class="opt.isCorrect ? 'font-semibold text-emerald-700 dark:text-emerald-300' : ''">
                <span>{{ opt.label }})</span><MathText :text="opt.text || '—'" />
              </li>
            </ul>
          </div>
          <p v-for="msg in otherErrors(qErrors, QUESTION_FIELDS)" :key="msg" class="field-error mt-3" role="alert">{{ msg }}</p>
          <div class="mt-4 flex gap-2"><button class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" :disabled="saving || uploadBusy" @click="saveQuestion">{{ saving ? 'Guardando...' : 'Guardar' }}</button><button class="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-border-subtle" @click="editorOpen=false">Cancelar</button></div>
        </div>
      </div>

      <div v-else-if="tab==='passages'">
        <div class="mb-3 flex justify-end"><button class="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-on-primary" @click="openNewPassage">Nueva lectura</button></div>
        <div class="space-y-3">
          <div v-for="p in passages" :key="p.slug" class="rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
            <div class="flex items-start justify-between gap-3"><div><p class="font-semibold">{{ p.title || p.slug }}</p><p class="text-xs text-slate-500">{{ p.slug }} · {{ p.areaName }} · {{ p.questionCount }} reactivos</p></div><div class="flex gap-2"><button class="text-sm text-brand-700 dark:text-brand-400" @click="editPassage({...p, originalSlug:p.slug})">Editar</button><button class="text-sm text-rose-700 dark:text-rose-400" @click="deletePassage(p.slug)">Eliminar</button></div></div>
            <p class="mt-2 line-clamp-3 text-sm text-slate-600 dark:text-slate-300">{{ p.text }}</p>
          </div>
        </div>
        <div v-if="passageOpen && passageEditor" class="mt-5 rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
          <h3 class="font-semibold">Editor de lectura</h3>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <label class="block text-sm"><span class="mb-1 block">Slug</span><input v-model="passageEditor.slug" class="field" :aria-invalid="!!pErrors['slug']" /><p v-if="pErrors['slug']" class="field-error" role="alert">{{ pErrors['slug'] }}</p></label>
            <label class="block text-sm"><span class="mb-1 block">Área (slug)</span><input v-model="passageEditor.areaSlug" class="field" :aria-invalid="!!pErrors['areaSlug']" /><p v-if="pErrors['areaSlug']" class="field-error" role="alert">{{ pErrors['areaSlug'] }}</p></label>
          </div>
          <label class="mt-3 block text-sm"><span class="mb-1 block">Título</span><input v-model="passageEditor.title" class="field" :aria-invalid="!!pErrors['title']" /><p v-if="pErrors['title']" class="field-error" role="alert">{{ pErrors['title'] }}</p></label>
          <label class="mt-3 block text-sm"><span class="mb-1 block">Texto</span><textarea v-model="passageEditor.text" rows="8" class="field" :aria-invalid="!!pErrors['text']"></textarea><p v-if="pErrors['text']" class="field-error" role="alert">{{ pErrors['text'] }}</p></label>
          <p v-for="msg in otherErrors(pErrors, ['slug', 'areaSlug', 'title', 'text'])" :key="msg" class="field-error mt-3" role="alert">{{ msg }}</p>
          <div class="mt-4 flex gap-2"><button class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary" @click="savePassage">Guardar</button><button class="rounded-lg border border-slate-300 px-4 py-2 text-sm dark:border-border-subtle" @click="passageOpen=false">Cancelar</button></div>
        </div>
      </div>

      <div v-else-if="tab==='import'">
        <p class="text-sm text-slate-600 dark:text-slate-300">Pega un JSON con <code>{"questions":[...]}</code> (mismo formato que <code>npm run import:questions</code>).</p>
        <textarea v-model="importText" rows="14" class="field mt-3 font-mono text-xs"></textarea>
        <div class="mt-3 flex gap-2"><button class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary" @click="runImport">Importar</button></div>
        <pre v-if="importResult" class="mt-4 overflow-auto rounded-lg bg-slate-950 p-3 text-xs text-slate-100">{{ JSON.stringify(importResult, null, 2) }}</pre>
      </div>

      <div v-else-if="tab==='reports'">
        <div class="mb-3 flex items-center gap-2">
          <select v-model="reportStatus" class="field max-w-[200px]"><option value="">Todos</option><option value="open">Abierto</option><option value="resolved">Resuelto</option><option value="dismissed">Descartado</option></select>
          <button class="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-border-subtle" @click="refresh()">Filtrar</button>
        </div>
        <div class="space-y-3">
          <div v-for="r in reports" :key="r.id" class="rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p class="font-medium">{{ r.questionSlug }} <span class="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{{ STATUS_LABELS[r.status] ?? r.status }}</span></p>
                <p class="text-xs text-slate-500 dark:text-text-secondary">{{ reportReasonLabel(r.reason) }} · {{ r.reporterEmail || 'anónimo' }} · {{ new Date(r.createdAt.includes('T') ? r.createdAt : r.createdAt.replace(' ', 'T') + 'Z').toLocaleString('es-MX') }}</p>
                <p v-if="r.notes" class="mt-2 text-sm text-slate-700 dark:text-slate-300">{{ r.notes }}</p>
              </div>
              <div class="flex gap-2">
                <template v-if="r.status === 'open'">
                  <button class="rounded border px-2 py-1 text-xs dark:border-border-subtle" @click="setReportStatus(r,'resolved')">Resolver</button>
                  <button class="rounded border px-2 py-1 text-xs dark:border-border-subtle" @click="setReportStatus(r,'dismissed')">Descartar</button>
                </template>
                <button v-else class="rounded border px-2 py-1 text-xs dark:border-border-subtle" @click="setReportStatus(r,'open')">Reabrir</button>
              </div>
            </div>
          </div>
          <div v-if="reports.length===0" class="py-6 text-center text-sm text-slate-500">No hay reportes.</div>
        </div>
      </div>

      <div v-else-if="tab==='users'">
        <div v-if="!auth.isAdmin" class="text-sm text-slate-500">Solo administradores.</div>
        <div v-else class="overflow-x-auto">
          <form class="mb-3 flex flex-wrap items-center gap-2" @submit.prevent="searchUsers">
            <input v-model="userSearch" type="search" placeholder="Buscar por nombre o correo" aria-label="Buscar usuarios" class="field max-w-xs" />
            <button type="submit" class="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-border-subtle">Buscar</button>
            <p class="text-xs text-slate-500">Asigna «Docente» para dar acceso al Panel docente.</p>
          </form>
          <div v-if="tempPassword" role="alert" class="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
            <p class="font-semibold">Contraseña temporal de {{ tempPassword.name }} ({{ tempPassword.email }})</p>
            <p class="mt-1 text-xs">Entrégala por un medio seguro. Solo se muestra esta vez y caduca el {{ fmtExpiry(tempPassword.expiresAt) }}; al entrar deberá cambiarla.</p>
            <div class="mt-3 flex flex-wrap items-center gap-2">
              <code class="select-all rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-mono text-base tracking-wide text-slate-900 dark:border-amber-800 dark:bg-slate-950 dark:text-slate-100">{{ tempPassword.password }}</code>
              <button type="button" class="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-brand-800" @click="copyTempPassword">Copiar</button>
              <button type="button" class="rounded-lg border border-slate-300 px-3 py-1.5 text-xs dark:border-border-subtle" @click="tempPassword = null">Ya la guardé, ocultar</button>
            </div>
          </div>
          <table class="min-w-full text-left text-sm">
            <thead class="border-b border-border-subtle text-slate-500 dark:border-border-subtle"><tr><th class="py-2 pr-3">Nombre</th><th class="py-2 pr-3">Correo</th><th class="py-2 pr-3">Rol</th><th class="py-2 pr-3">Activo</th><th class="py-2">Acción</th></tr></thead>
            <tbody>
              <tr v-for="u in users" :key="u.id" class="border-b border-slate-100 dark:border-border-subtle">
                <td class="py-2 pr-3">{{ u.name }}</td><td class="py-2 pr-3">{{ u.email }}</td>
                <td class="py-2 pr-3">
                  <select :value="u.role" class="rounded border border-slate-300 bg-white px-2 py-1 text-xs disabled:opacity-60 dark:border-border-subtle dark:bg-surface" :disabled="u.id === auth.user?.id" :title="u.id === auth.user?.id ? 'No puedes cambiar tu propio rol.' : undefined" :aria-label="`Rol de ${u.name}`" @change="changeRole(u, ($event.target as HTMLSelectElement).value)">
                    <option value="student">Estudiante</option><option value="teacher">Docente</option><option value="editor">Editor</option><option value="admin">Administrador</option>
                  </select>
                </td>
                <td class="py-2 pr-3">{{ u.isActive ? 'Sí' : 'No' }}<span v-if="u.credentialChangeRequired" class="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Debe cambiar contraseña</span></td>
                <td class="py-2">
                  <div class="flex flex-wrap gap-3">
                    <button v-if="u.id !== auth.user?.id" class="text-brand-700 dark:text-brand-400 hover:underline" @click="toggleUser(u)">{{ u.isActive ? 'Desactivar' : 'Activar' }}</button>
                    <button v-if="u.id !== auth.user?.id" class="text-brand-700 hover:underline disabled:opacity-50 dark:text-brand-400" :disabled="resettingId === u.id" @click="resetPassword(u)">{{ resettingId === u.id ? 'Restableciendo…' : 'Restablecer contraseña' }}</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div class="mt-3 flex items-center gap-2 text-sm"><button class="rounded border px-2 py-1 disabled:opacity-50 dark:border-border-subtle" :disabled="uPage<=1" @click="goToUserPage(uPage - 1)">Anterior</button><span>Página {{ uPage }} / {{ uTotalPages }}</span><button class="rounded border px-2 py-1 disabled:opacity-50 dark:border-border-subtle" :disabled="uPage>=uTotalPages" @click="goToUserPage(uPage + 1)">Siguiente</button></div>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
@reference "../style.css";
.field-error { @apply mt-1 text-xs font-medium text-rose-700 dark:text-rose-300; }
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-text-primary outline-none focus:border-brand-500 aria-[invalid=true]:border-rose-600 dark:border-border-subtle dark:bg-slate-950 dark:text-slate-100 dark:aria-[invalid=true]:border-rose-400; }
</style>
