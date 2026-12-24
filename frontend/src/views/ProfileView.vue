<script setup lang="ts">
import { askConfirm } from '../utils/dialog'
import { computed, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Award, CheckCircle2, Languages, LoaderCircle, TrendingUp } from '@lucide/vue'
import PasswordField from '../components/common/PasswordField.vue'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { authService } from '../services/authService'
import { profileService } from '../services/profileService'
import { examService } from '../services/examService'
import { validateModuleSelection } from '../data/catalog'
import { useCatalogStore } from '../stores/catalogStore'
import { useExamStore } from '../stores/examStore'
import { roleLabel, userInitials } from '../utils/user'

import type { HistoryMetrics } from '../types/api'

const auth = useAuthStore()
const toast = useToastStore()

const name = ref('')
const targetCareer = ref('')
const defaultModules = ref<string[]>([])
const savingProfile = ref(false)

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const savingPassword = ref(false)
const passwordError = ref('')

const metrics = ref<HistoryMetrics | null>(null)
const catalog = useCatalogStore()
const loadingMetrics = ref(true)

function syncForm() {
  if (!auth.user) return
  name.value = auth.user.name
  targetCareer.value = auth.user.targetCareer || ''
  defaultModules.value = [...(auth.user.defaultModuleSlugs || [])]
}
watch(() => auth.user?.id, syncForm, { immediate: true })

// After an admin reset only the password change is available (the server rejects everything else)
const mustChangePassword = computed(() => !!auth.user?.credentialChangeRequired)

async function loadProgress() {
  void catalog.load()
  loadingMetrics.value = true
  try {
    // The first page carries the metrics over every attempt (including the latest English level)
    const res = await examService.listHistory()
    metrics.value = res.metrics ?? null
  } catch { /* KPIs stay empty */ } finally {
    loadingMetrics.value = false
  }
}
onMounted(() => { if (!mustChangePassword.value) void loadProgress() })

// Most recent finished attempt that included the English diagnostic
const lastEnglishLevel = computed(() => metrics.value?.lastEnglishLevel ?? null)

const kpis = computed(() => [
  { label: 'Intentos completados', value: metrics.value?.totalCompleted ?? 0, icon: CheckCircle2, tone: 'text-text-primary dark:text-text-primary' },
  { label: 'Índice promedio', value: metrics.value?.averageIndex ?? '—', icon: TrendingUp, tone: 'text-brand-700 dark:text-brand-400' },
  { label: 'Mejor puntaje', value: metrics.value?.bestIndex ?? '—', icon: Award, tone: 'text-text-primary dark:text-text-primary' },
  { label: 'Último nivel de Inglés', value: lastEnglishLevel.value ?? 'Sin datos', icon: Languages, tone: lastEnglishLevel.value === 'Satisfactorio' ? 'text-emerald-700 dark:text-emerald-400' : lastEnglishLevel.value ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400 dark:text-slate-500' },
])

// Same rules as the exam setup: 2 specific, Premedicina alone, or the generals pair
function toggleDefaultModule(id: string) {
  const idx = defaultModules.value.indexOf(id)
  if (idx >= 0) defaultModules.value.splice(idx, 1)
  else if (defaultModules.value.length < 2) defaultModules.value.push(id)
}
const modulesValidation = computed(() => {
  if (defaultModules.value.length === 0) return { ok: true, message: 'Sin módulos predeterminados.' }
  if (catalog.status === 'error') return { ok: false, message: 'No se pudo cargar el catálogo de módulos.' }
  if (catalog.status !== 'ready') return { ok: false, message: 'Cargando módulos…' }
  return validateModuleSelection(defaultModules.value, catalog.modules)
})

async function saveProfile() {
  if (!modulesValidation.value.ok) { toast.error(modulesValidation.value.message); return }
  savingProfile.value = true
  try {
    const res = await profileService.updateProfile({
      name: name.value.trim(),
      targetCareer: targetCareer.value.trim(),
      defaultModuleSlugs: defaultModules.value.length ? defaultModules.value : null,
    })
    auth.setUser(res.user)
    // The next simulation starts from the modules just chosen
    if (res.user.defaultModuleSlugs?.length) exam.updateSetupDraft({ moduleIds: [...res.user.defaultModuleSlugs] })
    toast.success('Perfil actualizado.')
  } catch (e: any) {
    toast.error(e?.message || 'No se pudo actualizar el perfil.')
  } finally { savingProfile.value = false }
}

async function savePassword() {
  passwordError.value = ''
  if (newPassword.value.length < 8) { passwordError.value = 'La nueva contraseña debe tener al menos 8 caracteres.'; return }
  if (newPassword.value !== confirmPassword.value) { passwordError.value = 'Las contraseñas no coinciden.'; return }
  savingPassword.value = true
  try {
    const wasRequired = mustChangePassword.value
    const res = await authService.changePassword({ currentPassword: currentPassword.value, newPassword: newPassword.value })
    auth.setUser(res.user)
    currentPassword.value = ''; newPassword.value = ''; confirmPassword.value = ''
    toast.success('Contraseña actualizada.')
    if (wasRequired) void loadProgress()
  } catch (e: any) {
    passwordError.value = e?.message || 'No se pudo cambiar la contraseña.'
  } finally { savingPassword.value = false }
}

// Account deletion: first click opens the panel, the password plus a final confirm() delete it
const router = useRouter()
const exam = useExamStore()
const deleteOpen = ref(false)
const deletePassword = ref('')
const deleteError = ref('')
const deleting = ref(false)
function cancelDelete() { deleteOpen.value = false; deletePassword.value = ''; deleteError.value = '' }
async function deleteAccount() {
  deleteError.value = ''
  if (!deletePassword.value) { deleteError.value = 'Escribe tu contraseña para confirmar.'; return }
  if (!(await askConfirm('Última confirmación: se borrarán tu cuenta, tus intentos y tu pertenencia a grupos. Esta acción no se puede deshacer. ¿Eliminar tu cuenta?'))) return
  deleting.value = true
  try {
    await authService.deleteAccount(deletePassword.value)
    exam.clearForLogout()
    auth.clearLocal()
    toast.success('Tu cuenta y tus datos se eliminaron.')
    await router.replace({ name: 'login' })
  } catch (e: unknown) {
    deleteError.value = e instanceof Error && e.message ? e.message : 'No se pudo eliminar la cuenta.'
  } finally { deleting.value = false }
}

const createdAt = computed(() => auth.user?.createdAt
  ? new Date(auth.user.createdAt).toLocaleDateString('es-MX', { dateStyle: 'long' })
  : '—')
</script>

<template>
  <main class="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8">
    <!-- Cabecera -->
    <section class="card flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:p-6">
      <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-brand-700 text-xl font-bold text-on-primary dark:bg-brand-600">{{ userInitials(auth.user?.name) }}</div>
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <h1 class="truncate text-2xl font-bold text-text-primary dark:text-text-primary">{{ auth.user?.name }}</h1>
          <span class="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-semibold text-brand-800 dark:bg-brand-950/50 dark:text-brand-300">{{ roleLabel(auth.user?.role) }}</span>
        </div>
        <p class="mt-0.5 break-all text-sm text-slate-600 dark:text-slate-300">{{ auth.user?.email }}</p>
      </div>
      <dl class="grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:text-right">
        <dt class="text-slate-500 dark:text-text-secondary">Folio</dt>
        <dd class="font-mono font-semibold text-text-primary dark:text-text-primary">{{ auth.user?.folio }}</dd>
        <dt class="text-slate-500 dark:text-text-secondary">Miembro desde</dt>
        <dd class="text-text-primary dark:text-text-primary">{{ createdAt }}</dd>
      </dl>
    </section>

    <div v-if="mustChangePassword" role="alert" class="mt-6 rounded-2xl border border-amber-300 bg-amber-50 px-5 py-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <p class="font-semibold">Un administrador restableció tu contraseña.</p>
      <p class="mt-1">Escribe la contraseña temporal que te dio como «Contraseña actual» y elige una nueva para seguir usando el simulador.</p>
    </div>

    <!-- KPIs -->
    <section v-if="!mustChangePassword" class="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Resumen de progreso">
      <div v-for="k in kpis" :key="k.label" class="card p-4 light:border-t-[3px]! light:border-t-brand-antique!">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-medium text-slate-500 dark:text-text-secondary light:text-brand-old">{{ k.label }}</p>
          <component :is="k.icon" class="h-4 w-4 text-slate-400 dark:text-slate-500" />
        </div>
        <p v-if="loadingMetrics" class="mt-2 h-7 w-16 animate-pulse rounded bg-slate-100 dark:bg-slate-800"></p>
        <p v-else class="mt-1.5 truncate text-2xl font-bold" :class="[k.tone, typeof k.value === 'string' && k.value.length > 6 ? 'text-base sm:text-lg' : '']">{{ k.value }}</p>
      </div>
    </section>

    <div class="mt-6 grid gap-6 lg:grid-cols-2">
      <!-- Editar perfil -->
      <section v-if="!mustChangePassword" class="card p-5 sm:p-6">
        <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">Editar perfil</h2>
        <form class="mt-4 space-y-4" @submit.prevent="saveProfile">
          <div>
            <label for="pf-name" class="label">Nombre</label>
            <input id="pf-name" v-model="name" type="text" required minlength="2" class="field" />
          </div>
          <div>
            <label for="pf-career" class="label">Carrera objetivo</label>
            <input id="pf-career" v-model="targetCareer" type="text" class="field" placeholder="Ej. Ingeniería en Sistemas" />
          </div>
          <fieldset>
            <legend class="label">Módulos preferidos</legend>
            <p class="-mt-0.5 mb-2 text-xs text-slate-500 dark:text-text-secondary">Hasta 2. Se aplican las mismas reglas que en el simulacro.</p>
            <p v-if="catalog.status === 'loading' || catalog.status === 'idle'" class="text-xs text-slate-500 dark:text-text-secondary">Cargando módulos…</p>
            <p v-else-if="catalog.status === 'error'" role="alert" class="text-xs text-rose-700 dark:text-rose-300">
              No se pudo cargar el catálogo. <button type="button" class="font-semibold underline underline-offset-2" @click="catalog.load(true)">Reintentar</button>
            </p>
            <div v-else class="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
              <button
                v-for="m in catalog.modules"
                :key="m.id"
                type="button"
                class="rounded-full border px-2.5 py-1 text-xs font-medium transition"
                :class="defaultModules.includes(m.id)
                  ? 'border-brand-600 bg-brand-50 text-brand-800 dark:border-brand-500 dark:bg-brand-950/50 dark:text-brand-200'
                  : 'border-slate-200 text-slate-600 hover:border-border-subtle disabled:opacity-40 dark:border-border-subtle dark:text-slate-300 dark:hover:border-slate-500'"
                :aria-pressed="defaultModules.includes(m.id)"
                :disabled="!defaultModules.includes(m.id) && defaultModules.length >= 2"
                @click="toggleDefaultModule(m.id)"
              >{{ m.name.replace(' (módulo general)', '') }}</button>
            </div>
            <p class="mt-2 text-xs" :class="modulesValidation.ok ? 'text-slate-500 dark:text-text-secondary' : 'text-amber-700 dark:text-amber-300'">
              {{ defaultModules.length ? defaultModules.map((id) => catalog.moduleById(id)?.name ?? id).join(' + ') + ' — ' : '' }}{{ modulesValidation.message }}
            </p>
          </fieldset>
          <button type="submit" :disabled="savingProfile || !modulesValidation.ok" class="btn-primary">
            <LoaderCircle v-if="savingProfile" class="h-4 w-4 animate-spin" />
            {{ savingProfile ? 'Guardando…' : 'Guardar perfil' }}
          </button>
        </form>
      </section>

      <!-- Cambiar contraseña -->
      <section class="card p-5 sm:p-6">
        <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">Cambiar contraseña</h2>
        <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Al cambiarla se cerrarán tus sesiones en otros dispositivos.</p>
        <form class="mt-4 space-y-4" @submit.prevent="savePassword">
          <PasswordField id="pf-current" v-model="currentPassword" label="Contraseña actual" autocomplete="current-password" />
          <PasswordField id="pf-new" v-model="newPassword" label="Nueva contraseña" autocomplete="new-password" :minlength="8" hint="Mínimo 8 caracteres." />
          <PasswordField id="pf-confirm" v-model="confirmPassword" label="Confirmar nueva contraseña" autocomplete="new-password" :minlength="8" :invalid="!!confirmPassword && confirmPassword !== newPassword" />
          <p v-if="passwordError" role="alert" class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">{{ passwordError }}</p>
          <button type="submit" :disabled="savingPassword" class="btn-secondary">
            <LoaderCircle v-if="savingPassword" class="h-4 w-4 animate-spin" />
            {{ savingPassword ? 'Actualizando…' : 'Actualizar contraseña' }}
          </button>
        </form>
      </section>
    </div>

    <!-- Eliminar cuenta -->
    <section v-if="!mustChangePassword" class="card mt-6 border-rose-200 p-5 sm:p-6 dark:border-rose-900/60">
      <h2 class="text-lg font-semibold text-rose-800 dark:text-rose-300">Eliminar cuenta</h2>
      <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">
        Se borrarán tu cuenta, tus intentos, tus resultados, tu pertenencia a grupos y las notas de tus docentes. Los reportes de reactivos que enviaste se conservan sin tus datos.
        Consulta el <RouterLink to="/privacidad" class="font-medium text-brand-700 underline underline-offset-2 dark:text-brand-400">aviso de privacidad</RouterLink>.
      </p>
      <button v-if="!deleteOpen" type="button" class="btn-danger mt-4" @click="deleteOpen = true">Eliminar mi cuenta…</button>
      <form v-else class="mt-4 max-w-md space-y-4" @submit.prevent="deleteAccount">
        <PasswordField id="pf-delete" v-model="deletePassword" label="Escribe tu contraseña para confirmar" autocomplete="current-password" />
        <p v-if="deleteError" role="alert" class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">{{ deleteError }}</p>
        <div class="flex flex-wrap gap-2">
          <button type="submit" :disabled="deleting" class="btn-danger">
            <LoaderCircle v-if="deleting" class="h-4 w-4 animate-spin" />
            {{ deleting ? 'Eliminando…' : 'Eliminar definitivamente' }}
          </button>
          <button type="button" class="btn-secondary" :disabled="deleting" @click="cancelDelete">Cancelar</button>
        </div>
      </form>
    </section>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-border-subtle dark:bg-surface; }
.label { @apply mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200; }
.field { @apply w-full rounded-lg border border-border-subtle bg-white px-3 py-2.5 text-sm text-text-primary outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100 dark:border-border-subtle dark:bg-slate-950 dark:text-text-primary dark:focus:ring-brand-900/40; }
.btn-primary { @apply inline-flex items-center gap-2 rounded-lg bg-brand-700 px-4 py-2.5 text-sm font-semibold text-on-primary transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60 light:bg-brand-navy light:hover:bg-[#162C59] light:disabled:bg-brand-navy/58 light:disabled:text-[#FBF8F1] light:disabled:opacity-100; }
.btn-danger { @apply inline-flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 dark:hover:bg-rose-950/70; }
.btn-secondary { @apply inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:bg-app disabled:cursor-not-allowed disabled:opacity-60 dark:border-border-subtle dark:bg-slate-800 dark:text-text-primary dark:hover:bg-slate-700 light:border-[1.5px] light:border-[rgba(11,25,53,0.28)] light:text-brand-navy light:hover:border-brand-navy light:hover:bg-brand-ivory; }
</style>
