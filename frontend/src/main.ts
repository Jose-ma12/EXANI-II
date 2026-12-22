import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)

// apply persisted theme early
import { useExamStore } from './stores/examStore'
import { useAuthStore } from './stores/authStore'
import { setUnauthorizedHandler } from './services/apiClient'
const store = useExamStore(pinia)
store.applyTheme()

// Session expired or revoked server-side: drop local state and ask to log in again
setUnauthorizedHandler(() => {
  const auth = useAuthStore(pinia)
  if (!auth.user) return
  // A rejected exam submit keeps its answers on this device and shows the reason; logging in again
  // reloads the attempt from local storage and submits it automatically
  if (store.submitStatus === 'sending') {
    auth.setUser(null)
    return
  }
  store.clearForLogout()
  auth.clearLocal()
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) void router.replace({ name: 'login', query: { redirect: current.fullPath } })
})

app.mount('#app')
