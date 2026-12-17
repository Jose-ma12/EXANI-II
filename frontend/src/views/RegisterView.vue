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

const name = ref('')
const email = ref('')
const password = ref('')
const confirm = ref('')
const loading = ref(false)
const error = ref('')
const submitted = ref(false)

const redirect = computed(() => {
  const r = route.query.redirect
  // only same-origin paths; '//host' would be protocol-relative
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/'
})

// Inline field errors, shown after the first submit attempt
const fieldErrors = computed(() => ({
  name: name.value.trim().length < 2 ? 'Escribe tu nombre (mínimo 2 caracteres).' : '',
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim()) ? '' : 'Escribe un correo válido.',
  password: password.value.length < 8 ? 'La contraseña debe tener al menos 8 caracteres.' : '',
  confirm: confirm.value !== password.value ? 'Las contraseñas no coinciden.' : '',
}))
const hasFieldErrors = computed(() => Object.values(fieldErrors.value).some(Boolean))

async function submit() {
  submitted.value = true
  error.value = ''
  if (hasFieldErrors.value) return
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
  <AuthShell eyebrow="Cuenta nueva" title="Crear cuenta" subtitle="Guarda tu progreso e historial de simulacros.">
    <form class="space-y-4" novalidate @submit.prevent="submit">
      <div>
        <label for="reg-name" class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Nombre</label>
        <input id="reg-name" v-model="name" type="text" autocomplete="name" required class="field" :class="submitted && fieldErrors.name ? 'field-invalid' : ''" placeholder="Tu nombre" />
        <p v-if="submitted && fieldErrors.name" class="field-error">{{ fieldErrors.name }}</p>
      </div>
      <div>
        <label for="reg-email" class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Correo</label>
        <input id="reg-email" v-model="email" type="email" autocomplete="email" required class="field" :class="submitted && fieldErrors.email ? 'field-invalid' : ''" placeholder="tu@correo.com" />
        <p v-if="submitted && fieldErrors.email" class="field-error">{{ fieldErrors.email }}</p>
      </div>
      <div>
        <PasswordField id="reg-password" v-model="password" label="Contraseña" autocomplete="new-password" :minlength="8" hint="Mínimo 8 caracteres." :invalid="submitted && !!fieldErrors.password" />
        <p v-if="submitted && fieldErrors.password" class="field-error">{{ fieldErrors.password }}</p>
      </div>
      <div>
        <PasswordField id="reg-confirm" v-model="confirm" label="Confirmar contraseña" autocomplete="new-password" :minlength="8" :invalid="submitted && !!fieldErrors.confirm" />
        <p v-if="submitted && fieldErrors.confirm" class="field-error">{{ fieldErrors.confirm }}</p>
      </div>

      <p v-if="error" role="alert" class="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
        <CircleAlert class="mt-0.5 h-4 w-4 shrink-0" />{{ error }}
      </p>

      <button type="submit" :disabled="loading" class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60">
        <LoaderCircle v-if="loading" class="h-4 w-4 animate-spin" />
        {{ loading ? 'Creando cuenta…' : 'Crear cuenta' }}
      </button>
    </form>

    <template #footer>
      ¿Ya tienes cuenta?
      <RouterLink :to="{ name: 'login', query: route.query }" class="font-semibold text-teal-700 hover:underline dark:text-teal-400">Inicia sesión</RouterLink>
    </template>
  </AuthShell>
</template>

<style scoped>
@reference "../style.css";
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none transition focus:border-teal-500 focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-teal-900/40; }
.field-invalid { @apply border-rose-400 dark:border-rose-700; }
.field-error { @apply mt-1.5 text-xs font-medium text-rose-700 dark:text-rose-300; }
</style>
