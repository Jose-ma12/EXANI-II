<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter, RouterLink } from 'vue-router'
import { CircleAlert, LoaderCircle } from '@lucide/vue'
import AuthShell from '../components/common/AuthShell.vue'
import PasswordField from '../components/common/PasswordField.vue'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'
import { useExamStore } from '../stores/examStore'

const auth = useAuthStore()
const toast = useToastStore()
const exam = useExamStore()
const route = useRoute()
const router = useRouter()

const email = ref('')
const password = ref('')
const loading = ref(false)
const error = ref('')

const redirect = computed(() => {
  const r = route.query.redirect
  // only same-origin paths; '//host' would be protocol-relative
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/'
})

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await auth.login({ email: email.value.trim(), password: password.value })
    exam.hydrateForCurrentUser()
    toast.success('Sesión iniciada.')
    await router.replace(redirect.value)
  } catch (e: any) {
    error.value = e?.message || 'No se pudo iniciar sesión.'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthShell eyebrow="Cuenta" title="Iniciar sesión" subtitle="Accede para guardar tu historial y continuar tus intentos.">
    <form class="space-y-5" novalidate @submit.prevent="submit">
      <div>
        <label for="login-email" class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Correo</label>
        <input id="login-email" v-model="email" type="email" autocomplete="email" required class="field" :class="error ? 'field-invalid' : ''" placeholder="tu@correo.com" />
      </div>
      <PasswordField id="login-password" v-model="password" label="Contraseña" autocomplete="current-password" :invalid="!!error" />

      <p v-if="error" role="alert" class="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
        <CircleAlert class="mt-0.5 h-4 w-4 shrink-0" />{{ error }}
      </p>

      <button type="submit" :disabled="loading || !email || !password" class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60">
        <LoaderCircle v-if="loading" class="h-4 w-4 animate-spin" />
        {{ loading ? 'Entrando…' : 'Entrar' }}
      </button>
    </form>

    <template #footer>
      ¿No tienes cuenta?
      <RouterLink :to="{ name: 'register', query: route.query }" class="font-semibold text-teal-700 hover:underline dark:text-teal-400">Regístrate gratis</RouterLink>
    </template>
  </AuthShell>
</template>

<style scoped>
@reference "../style.css";
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-teal-900/40; }
.field-invalid { @apply border-rose-400 dark:border-rose-700; }
</style>
