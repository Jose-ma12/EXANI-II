import { createRouter, createWebHistory } from 'vue-router'
import { useExamStore } from '../stores/examStore'
import { useAuthStore } from '../stores/authStore'
import { useToastStore } from '../stores/toastStore'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior() { return { top: 0 } },
  routes: [
    { path: '/', name: 'setup', component: () => import('../views/SetupView.vue'), meta: { requiresAuth: true } },
    { path: '/login', name: 'login', component: () => import('../views/LoginView.vue'), meta: { guestOnly: true } },
    { path: '/registro', name: 'register', component: () => import('../views/RegisterView.vue'), meta: { guestOnly: true } },
    // Public: linked from the login and registration screens
    { path: '/privacidad', name: 'privacy', component: () => import('../views/PrivacyView.vue') },
    { path: '/perfil', name: 'profile', component: () => import('../views/ProfileView.vue'), meta: { requiresAuth: true } },
    { path: '/historial', name: 'history', component: () => import('../views/HistoryView.vue'), meta: { requiresAuth: true } },
    { path: '/admin', name: 'admin', component: () => import('../views/AdminView.vue'), meta: { requiresAuth: true, roles: ['editor', 'admin'] } },
    { path: '/docente', name: 'teacher', component: () => import('../views/TeacherView.vue'), meta: { requiresAuth: true, roles: ['teacher', 'admin'] } },
    { path: '/mi-clase', name: 'my-class', component: () => import('../views/MyClassView.vue'), meta: { requiresAuth: true } },
    { path: '/acceso', name: 'access', component: () => import('../views/AccessView.vue'), meta: { requiresAuth: true } },
    { path: '/examen', name: 'exam', component: () => import('../views/ExamView.vue'), meta: { requiresAuth: true } },
    { path: '/resultados/:id?', name: 'results', component: () => import('../views/ResultsView.vue'), meta: { requiresAuth: true } },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: () => import('../views/NotFoundView.vue') },
  ],
})

let hydratedOnce = false

router.beforeEach(async (to) => {
  const auth = useAuthStore()
  const store = useExamStore()
  if (!hydratedOnce) {
    await auth.hydrate()
    store.hydrateForCurrentUser()
    hydratedOnce = true
  }

  const isAuth = auth.isAuthenticated
  const roles = (to.meta.roles as string[] | undefined) || null
  if (to.meta.requiresAuth && !isAuth) {
    // "/" is the default destination after login, so it needs no redirect param
    return to.fullPath === '/' ? { name: 'login' } : { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.meta.guestOnly && isAuth) return { name: 'setup' }
  // After an admin reset the account must change its password first (the server blocks everything else)
  if (auth.user?.credentialChangeRequired && to.name !== 'profile') return { name: 'profile' }
  if (roles && (!auth.user || !roles.includes(auth.user.role))) {
    if (to.name === 'teacher') useToastStore().info('El panel docente es solo para cuentas de docente.')
    return { name: 'setup' }
  }

  const hasActive = !!store.attempt && (store.attempt.status === 'active' || store.attempt.status === 'paused')
  const hasFinished = !!store.attempt && store.attempt.status === 'finished' && !!store.lastResult

  if (to.name === 'exam' && !hasActive) return hasFinished ? { name: 'results' } : { name: 'setup' }
  if (to.name === 'access' && !hasActive && !store.setupDraft) return { name: 'setup' }
  if (to.name === 'results' && !to.params.id && !hasFinished && !hasActive) return { name: 'setup' }
  return true
})

export default router