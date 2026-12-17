import { createRouter, createWebHistory } from 'vue-router'
import { useExamStore } from '../stores/examStore'
import SetupView from '../views/SetupView.vue'
import AccessView from '../views/AccessView.vue'
import ExamView from '../views/ExamView.vue'
import ResultsView from '../views/ResultsView.vue'

const router = createRouter({
  history: createWebHistory(),
  scrollBehavior() {
    return { top: 0 }
  },
  routes: [
    { path: '/', name: 'setup', component: SetupView },
    { path: '/acceso', name: 'access', component: AccessView },
    { path: '/examen', name: 'exam', component: ExamView },
    { path: '/resultados', name: 'results', component: ResultsView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach((to) => {
  const store = useExamStore()
  const hasActive = !!store.attempt && (store.attempt.status === 'active' || store.attempt.status === 'paused')
  const hasFinished = !!store.attempt && store.attempt.status === 'finished' && !!store.lastResult

  if (to.name === 'exam' && !hasActive) {
    return hasFinished ? { name: 'results' } : { name: 'setup' }
  }
  if (to.name === 'access' && !hasActive && !store.setupDraft) {
    return { name: 'setup' }
  }
  if (to.name === 'results' && !hasFinished) {
    return hasActive ? { name: 'exam' } : { name: 'setup' }
  }
  return true
})

export default router
