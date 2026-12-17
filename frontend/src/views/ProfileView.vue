<script setup lang="ts">
import { computed, ref, watchEffect } from 'vue'

import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { authService } from '../services/authService'
import { profileService } from '../services/profileService'
import { examService } from '../services/examService'

const auth = useAuthStore()
const toast = useToastStore()


const name = ref('')
const targetCareer = ref('')
const defaultModulesText = ref('')
const savingProfile = ref(false)

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const savingPassword = ref(false)

const metrics = ref<any>(null)

watchEffect(() => {
  if (auth.user) {
    name.value = auth.user.name
    targetCareer.value = auth.user.targetCareer || ''
    defaultModulesText.value = (auth.user.defaultModuleSlugs || []).join(', ')
  }
})

async function loadMetrics() {
  try {
    const res = await examService.listHistory()
    metrics.value = res.metrics
  } catch { /* ignore */ }
}
loadMetrics()

function parseModules(input: string) {
  const parts = input.split(',').map(s => s.trim()).filter(Boolean)
  return parts.length ? parts.slice(0, 2) : null
}

async function saveProfile() {
  savingProfile.value = true
  try {
    const res = await profileService.updateProfile({
      name: name.value.trim(),
      targetCareer: targetCareer.value.trim(),
      defaultModuleSlugs: parseModules(defaultModulesText.value),
    })
    auth.setUser(res.user)
    toast.success('Perfil actualizado.')
  } catch (e: any) {
    toast.error(e?.message || 'No se pudo actualizar el perfil.')
  } finally { savingProfile.value = false }
}

async function savePassword() {
  if (newPassword.value !== confirmPassword.value) { toast.error('Las contraseñas no coinciden.'); return }
  savingPassword.value = true
  try {
    const res = await authService.changePassword({ currentPassword: currentPassword.value, newPassword: newPassword.value })
    auth.setUser(res.user)
    currentPassword.value = ''; newPassword.value = ''; confirmPassword.value = ''
    toast.success('Contraseña actualizada.')
  } catch (e: any) {
    toast.error(e?.message || 'No se pudo cambiar la contraseña.')
  } finally { savingPassword.value = false }
}

const roleLabel = computed(() => ({ student: 'Estudiante', editor: 'Editor', admin: 'Administrador' } as Record<string, string>)[auth.user?.role ?? ''] ?? '—')
const createdAt = computed(() => auth.user?.createdAt ? new Date(auth.user.createdAt).toLocaleString('es-MX') : '-')
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <div class="mb-6">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">Mi cuenta</p>
      <h1 class="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">Perfil</h1>
    </div>

    <div class="grid gap-6 lg:grid-cols-[1fr_1fr]">
      <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h2 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Datos de cuenta</h2>
        <dl class="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt class="text-slate-500 dark:text-slate-400">Folio</dt><dd class="font-mono font-medium text-slate-900 dark:text-slate-100">{{ auth.user?.folio }}</dd></div>
          <div><dt class="text-slate-500 dark:text-slate-400">Rol</dt><dd class="font-medium text-slate-900 dark:text-slate-100">{{ roleLabel }}</dd></div>
          <div><dt class="text-slate-500 dark:text-slate-400">Correo</dt><dd class="font-medium text-slate-900 dark:text-slate-100 break-all">{{ auth.user?.email }}</dd></div>
          <div><dt class="text-slate-500 dark:text-slate-400">Fecha de registro</dt><dd class="text-slate-900 dark:text-slate-100">{{ createdAt }}</dd></div>
        </dl>

        <form class="mt-6 space-y-4" @submit.prevent="saveProfile">
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Nombre</span>
            <input v-model="name" type="text" required class="field" />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Carrera objetivo</span>
            <input v-model="targetCareer" type="text" class="field" placeholder="Ej. Ingeniería en Sistemas" />
          </label>
          <label class="block">
            <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Módulos predeterminados (slugs, separados por coma)</span>
            <input v-model="defaultModulesText" type="text" class="field" placeholder="Ej. calculo, fisica" />
            <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Se usarán como referencia para tu configuración. Máximo 2.</p>
          </label>
          <button type="submit" :disabled="savingProfile" class="rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
            {{ savingProfile ? 'Guardando...' : 'Guardar perfil' }}
          </button>
        </form>
      </section>

      <div class="space-y-6">
        <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Resumen de progreso</h2>
          <div class="mt-4 grid grid-cols-3 gap-3">
            <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p class="text-xs text-slate-500 dark:text-slate-400">Intentos</p>
              <p class="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ metrics?.totalCompleted ?? 0 }}</p>
            </div>
            <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p class="text-xs text-slate-500 dark:text-slate-400">Promedio</p>
              <p class="mt-1 text-2xl font-bold text-teal-700 dark:text-teal-400">{{ metrics?.averageIndex ?? '-' }}</p>
            </div>
            <div class="rounded-xl bg-slate-50 p-4 dark:bg-slate-800/60">
              <p class="text-xs text-slate-500 dark:text-slate-400">Mejor</p>
              <p class="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ metrics?.bestIndex ?? '-' }}</p>
            </div>
          </div>
        </section>

        <section class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Cambiar contraseña</h2>
          <form class="mt-4 space-y-4" @submit.prevent="savePassword">
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Contraseña actual</span>
              <input v-model="currentPassword" type="password" autocomplete="current-password" required class="field" />
            </label>
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Nueva contraseña</span>
              <input v-model="newPassword" type="password" autocomplete="new-password" required minlength="8" class="field" />
            </label>
            <label class="block">
              <span class="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-200">Confirmar nueva contraseña</span>
              <input v-model="confirmPassword" type="password" autocomplete="new-password" required minlength="8" class="field" />
            </label>
            <p class="text-xs text-slate-500 dark:text-slate-400">Al cambiar la contraseña se cerrarán otras sesiones.</p>
            <button type="submit" :disabled="savingPassword" class="rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 disabled:opacity-60">
              {{ savingPassword ? 'Actualizando...' : 'Actualizar contraseña' }}
            </button>
          </form>
        </section>
      </div>
    </div>
  </main>
</template>

<style scoped>
@reference "../style.css";
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-teal-900/40; }
</style>