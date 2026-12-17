<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { GraduationCap, LogOut, Moon, Sun, UserRound } from '@lucide/vue'
import { useAuthStore } from '../../stores/authStore'
import { useExamStore } from '../../stores/examStore'

const auth = useAuthStore()
const exam = useExamStore()
const route = useRoute()
const router = useRouter()

const isExamActive = computed(() => route.name === 'exam' && !!exam.attempt && (exam.attempt.status === 'active' || exam.attempt.status === 'paused'))

async function logout() {
  exam.clearForLogout()
  await auth.logout()
  await router.push('/')
}
</script>

<template>
  <header class="border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
    <div class="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
      <div class="flex items-center gap-3">
        <RouterLink to="/" class="flex items-center gap-3">
          <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-700 text-white">
            <GraduationCap class="h-5 w-5" />
          </div>
          <div class="leading-tight">
            <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">Práctica EXANI-II</p>
            <p class="text-sm font-bold text-slate-900 dark:text-slate-100">Simulador</p>
          </div>
        </RouterLink>
        <nav v-if="!isExamActive" class="ml-2 hidden items-center gap-1 md:flex">
          <RouterLink to="/" class="nav-link" active-class="nav-link-active">Inicio</RouterLink>
          <RouterLink v-if="auth.isAuthenticated" to="/historial" class="nav-link" active-class="nav-link-active">Historial</RouterLink>
          <RouterLink v-if="auth.isAuthenticated" to="/perfil" class="nav-link" active-class="nav-link-active">Perfil</RouterLink>
          <RouterLink v-if="auth.isEditor" to="/admin" class="nav-link" active-class="nav-link-active">Admin</RouterLink>
        </nav>
      </div>

      <div class="flex items-center gap-2">
        <button type="button" class="icon-btn" :title="exam.darkMode ? 'Modo claro' : 'Modo oscuro'" @click="exam.toggleDarkMode()">
          <Sun v-if="exam.darkMode" class="h-4 w-4" />
          <Moon v-else class="h-4 w-4" />
        </button>

        <template v-if="!isExamActive">
          <template v-if="auth.isAuthenticated">
            <RouterLink to="/perfil" class="hidden items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:inline-flex">
              <UserRound class="h-4 w-4" />
              <span class="max-w-[140px] truncate">{{ auth.user?.name }}</span>
            </RouterLink>
            <button type="button" class="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" @click="logout">
              <LogOut class="h-4 w-4" /><span class="hidden sm:inline">Salir</span>
            </button>
          </template>
          <template v-else>
            <RouterLink to="/login" class="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800">Iniciar sesión</RouterLink>
            <RouterLink to="/registro" class="rounded-lg bg-teal-700 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-800">Crear cuenta</RouterLink>
          </template>
        </template>
        <span v-else class="rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">Examen en curso</span>
      </div>
    </div>
    <nav v-if="!isExamActive && auth.isAuthenticated" class="border-t border-slate-100 px-4 py-2 dark:border-slate-800 md:hidden">
      <div class="mx-auto flex max-w-7xl gap-2 overflow-x-auto">
        <RouterLink to="/" class="nav-link" active-class="nav-link-active">Inicio</RouterLink>
        <RouterLink to="/historial" class="nav-link" active-class="nav-link-active">Historial</RouterLink>
        <RouterLink to="/perfil" class="nav-link" active-class="nav-link-active">Perfil</RouterLink>
        <RouterLink v-if="auth.isEditor" to="/admin" class="nav-link" active-class="nav-link-active">Admin</RouterLink>
      </div>
    </nav>
  </header>
</template>

<style scoped>
@reference "../../style.css";
.nav-link { @apply rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white; }
.nav-link-active { @apply bg-teal-50 text-teal-800 dark:bg-teal-950/30 dark:text-teal-300; }
.icon-btn { @apply inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200; }
</style>