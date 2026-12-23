<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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

      <button type="submit" :disabled="loading || !email || !password" class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-4 py-3 text-sm font-semibold text-on-primary transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60">
        <LoaderCircle v-if="loading" class="h-4 w-4 animate-spin" />
        {{ loading ? 'Entrando…' : 'Entrar' }}
      </button>
      <p class="text-center text-xs text-slate-600 dark:text-slate-300">
        Consulta el <RouterLink to="/privacidad" class="font-medium text-brand-700 underline underline-offset-2 dark:text-brand-400">aviso de privacidad</RouterLink>.
      </p>
    </form>
  </AuthShell>
</template>

<style scoped>
@reference "../style.css";
.field { @apply w-full rounded-lg border border-border-subtle bg-white px-3 py-2.5 text-sm text-text-primary outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-100 dark:border-border-subtle dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-brand-900/40 light:border-[rgba(180,122,25,0.55)] light:focus:border-brand-navy light:focus:ring-brand-bright/40; }
.field-invalid { @apply border-rose-400 dark:border-rose-700; }
</style>
