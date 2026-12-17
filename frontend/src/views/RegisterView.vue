<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { useExamStore } from '../stores/examStore'

const auth = useAuthStore()
const toast = useToastStore()
const exam = useExamStore()
const route = useRoute()
const router = useRouter()

const name = ref('')
const email = ref('')
const password = ref('')
const confirm = ref('')
const showPassword = ref(false)
const capsLock = ref(false)
const loading = ref(false)
const error = ref('')

const redirect = computed(() => {
  const r = route.query.redirect
  // only same-origin paths; '//host' would be protocol-relative
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/'
})

function onCaps(e: KeyboardEvent | MouseEvent) { capsLock.value = e.getModifierState?.('CapsLock') ?? false }

async function submit() {
  error.value = ''
  if (password.value !== confirm.value) { error.value = 'Las contraseñas no coinciden.'; return }
  loading.value = true
  try {
    await auth.register({ name: name.value.trim(), email: email.value.trim(), password: password.value })
    exam.hydrateForCurrentUser()
    toast.success('Cuenta creada.')
    await router.replace(redirect.value)
  } catch (e: any) {
    error.value = e?.message || 'No se pudo crear la cuenta.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-7xl items-center justify-center px-4 py-10 sm:px-6">
    <div class="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">Cuenta</p>
      <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">Crear cuenta</h1>
      <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Guarda tu progreso e historial de simulacros.</p>

      <form class="mt-6 space-y-4" @submit.prevent="submit">
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Nombre</span>
          <input v-model="name" type="text" autocomplete="name" required minlength="2" class="field" placeholder="Tu nombre" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Correo</span>
          <input v-model="email" type="email" autocomplete="email" required class="field" placeholder="tu@correo.com" />
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Contraseña</span>
          <div class="relative">
            <input v-model="password" :type="showPassword ? 'text' : 'password'" autocomplete="new-password" required minlength="8" class="field pr-20"
              @keyup="onCaps" @keydown="onCaps" @click="onCaps" />
            <button type="button" class="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" @click="showPassword = !showPassword">
              {{ showPassword ? 'Ocultar' : 'Mostrar' }}
            </button>
          </div>
          <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Mínimo 8 caracteres.</p>
          <p v-if="capsLock" class="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">Bloq Mayús está activado.</p>
        </label>
        <label class="block">
          <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Confirmar contraseña</span>
          <input v-model="confirm" :type="showPassword ? 'text' : 'password'" autocomplete="new-password" required minlength="8" class="field" />
        </label>
        <p v-if="error" class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-200">{{ error }}</p>
        <button type="submit" :disabled="loading" class="w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
          {{ loading ? 'Creando cuenta...' : 'Crear cuenta' }}
        </button>
      </form>

      <p class="mt-5 text-sm text-slate-600 dark:text-slate-300">
        ¿Ya tienes cuenta?
        <RouterLink :to="{ name: 'login', query: route.query }" class="font-medium text-teal-700 hover:underline dark:text-teal-400">Inicia sesión</RouterLink>
      </p>
    </div>
  </main>
</template>

<style scoped>
@reference "../style.css";
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-teal-900/40; }
</style>