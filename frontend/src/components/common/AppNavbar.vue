<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { ChevronDown, GraduationCap, LogOut, Moon, Sun } from '@lucide/vue'
import { useAuthStore } from '../../stores/authStore'
import { useExamStore } from '../../stores/examStore'
import { roleLabel, userInitials } from '../../utils/user'

const auth = useAuthStore()
const exam = useExamStore()
const route = useRoute()
const router = useRouter()

const menuOpen = ref(false)
const menuRoot = ref<HTMLElement | null>(null)

const isExamActive = computed(() => route.name === 'exam' && !!exam.attempt && (exam.attempt.status === 'active' || exam.attempt.status === 'paused'))
const initials = computed(() => userInitials(auth.user?.name))

const links = computed(() => [
  { to: '/', label: 'Inicio', exact: true },
  { to: '/historial', label: 'Historial', exact: false },
  { to: '/perfil', label: 'Perfil', exact: false },
  ...(auth.isStudent ? [{ to: '/mi-clase', label: 'Mi grupo', exact: false }] : []),
  ...(auth.isTeacher ? [{ to: '/docente', label: 'Panel docente', exact: false }] : []),
  ...(auth.isEditor ? [{ to: '/admin', label: 'Admin', exact: false }] : []),
])

// Guests only ever see the link to the opposite auth screen (keeping ?redirect)
const guestLink = computed(() => route.name === 'login'
  ? { to: { name: 'register', query: route.query }, label: 'Crear cuenta' }
  : { to: { name: 'login', query: route.name === 'register' ? route.query : {} }, label: 'Iniciar sesión' })

async function logout() {
  menuOpen.value = false
  // Queued exam answers are sent while the session is still valid
  await exam.flushAnswers()
  exam.clearForLogout()
  await auth.logout()
  await router.push({ name: 'login' })
}

function onDocumentClick(e: MouseEvent) {
  if (menuOpen.value && menuRoot.value && !menuRoot.value.contains(e.target as Node)) menuOpen.value = false
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') menuOpen.value = false
}
onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onKeydown)
})
onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onKeydown)
})
watch(() => route.fullPath, () => { menuOpen.value = false })
</script>

<template>
  <header class="sticky top-0 z-40 border-b border-border-subtle bg-surface light:border-b-2 light:border-brand-antique light:bg-brand-navy">
    <div class="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
      <div class="flex items-center gap-6">
        <RouterLink :to="auth.isAuthenticated ? '/' : { name: 'login' }" class="flex items-center gap-3">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl text-on-primary dark:bg-brand-700 light:bg-brand-bright light:text-brand-navy">
            <GraduationCap class="h-5 w-5" />
          </div>
          <div class="hidden leading-tight sm:block">
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400 light:text-brand-bright">Práctica EXANI-II</p>
            <p class="text-sm font-bold text-text-primary dark:text-text-primary light:text-brand-ivory">Simulador</p>
          </div>
        </RouterLink>
        <nav v-if="auth.isAuthenticated && !isExamActive" class="hidden items-center gap-5 md:flex" aria-label="Principal">
          <RouterLink v-for="l in links" :key="l.to" :to="l.to" class="nav-link" :exact-active-class="l.exact ? 'nav-link-active' : ''" :active-class="l.exact ? '' : 'nav-link-active'">{{ l.label }}</RouterLink>
        </nav>
      </div>

      <div class="flex items-center gap-2">
        <button type="button" class="icon-btn" :aria-label="exam.darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'" :title="exam.darkMode ? 'Modo claro' : 'Modo oscuro'" @click="exam.toggleDarkMode()">
          <Sun v-if="exam.darkMode" class="h-4 w-4" />
          <Moon v-else class="h-4 w-4" />
        </button>

        <span v-if="isExamActive" class="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">Examen en curso</span>

        <div v-else-if="auth.isAuthenticated" ref="menuRoot" class="relative">
          <button
            type="button"
            class="flex items-center gap-2 rounded-xl border border-border-subtle py-1 pl-1 pr-2 text-left hover:bg-slate-50 dark:border-border-subtle dark:hover:bg-slate-800 light:border-brand-ivory/25 light:hover:bg-[#162C59]"
            aria-haspopup="menu"
            :aria-expanded="menuOpen"
            @click="menuOpen = !menuOpen"
          >
            <span class="avatar">{{ initials }}</span>
            <span class="hidden max-w-[160px] leading-tight sm:block">
              <span class="block truncate text-sm font-semibold text-text-primary dark:text-text-primary light:text-brand-ivory">{{ auth.user?.name }}</span>
              <span class="block text-[11px] text-slate-500 dark:text-text-secondary light:text-brand-ivory/70">{{ roleLabel(auth.user?.role) }}</span>
            </span>
            <ChevronDown class="h-4 w-4 text-slate-500 transition light:text-brand-ivory/70" :class="menuOpen ? 'rotate-180' : ''" />
          </button>

          <div v-if="menuOpen" role="menu" class="absolute right-0 mt-2 w-64 overflow-hidden rounded-xl border border-border-subtle bg-white shadow-lg dark:border-border-subtle dark:bg-surface light:shadow-[0_10px_28px_rgba(11,25,53,0.12)]">
            <div class="flex items-center gap-3 border-b border-slate-100 px-4 py-3 dark:border-border-subtle light:border-border-subtle">
              <span class="avatar">{{ initials }}</span>
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-text-primary dark:text-text-primary">{{ auth.user?.name }}</p>
                <p class="truncate text-xs text-slate-500 dark:text-text-secondary">{{ auth.user?.email }} · {{ roleLabel(auth.user?.role) }}</p>
              </div>
            </div>
            <div class="py-1">
              <button type="button" role="menuitem" class="menu-item w-full text-rose-700 dark:text-rose-300" @click="logout"><LogOut class="h-4 w-4" />Cerrar sesión</button>
            </div>
          </div>
        </div>

        <RouterLink v-else :to="guestLink.to" class="whitespace-nowrap rounded-lg px-3 py-2 text-sm font-semibold text-on-primary dark:bg-brand-700 dark:hover:bg-brand-800 light:border light:border-brand-antique light:bg-brand-bright light:text-brand-navy light:hover:bg-brand-antique">{{ guestLink.label }}</RouterLink>
      </div>
    </div>

    <!-- Móvil: los enlaces principales siguen visibles en una segunda fila -->
    <nav v-if="auth.isAuthenticated && !isExamActive" class="border-t border-slate-100 px-4 dark:border-border-subtle light:border-brand-ivory/15 md:hidden" aria-label="Principal (móvil)">
      <div class="mx-auto flex max-w-[1320px] gap-5 overflow-x-auto">
        <RouterLink v-for="l in links" :key="l.to" :to="l.to" class="nav-link whitespace-nowrap py-2" :exact-active-class="l.exact ? 'nav-link-active' : ''" :active-class="l.exact ? '' : 'nav-link-active'">{{ l.label }}</RouterLink>
      </div>
    </nav>
  </header>
</template>

<style scoped>
@reference "../../style.css";
/* Discreet text links: they must not compete with the solid action button */
.nav-link { @apply border-b-2 border-transparent py-1 text-sm font-medium text-text-secondary transition hover:text-text-primary dark:text-slate-300 dark:hover:text-on-primary light:text-brand-ivory/80 light:hover:text-brand-ivory; }
.nav-link-active { @apply border-brand-600 text-text-primary dark:border-brand-400 dark:text-on-primary light:border-brand-bright light:text-brand-bright; }
.icon-btn { @apply inline-flex items-center justify-center rounded-lg border border-border-subtle bg-white p-2 text-text-secondary hover:bg-slate-50 dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 light:border-brand-ivory/25 light:bg-transparent light:text-brand-ivory light:hover:bg-[#162C59]; }
.avatar { @apply flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-700 text-xs font-bold text-on-primary dark:bg-brand-600 light:bg-brand-bright light:text-brand-navy; }
.menu-item { @apply flex items-center gap-2.5 px-4 py-2 text-sm text-text-secondary hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800; }
</style>
