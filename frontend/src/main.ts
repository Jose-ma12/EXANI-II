import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import './app-light.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)

// apply persisted theme early
import { useExamStore } from './stores/examStore'
import { setUnauthorizedHandler } from './services/apiClient'
import { handleExpiredSession } from './services/sessionExpiry'
const store = useExamStore(pinia)
store.applyTheme()

// Session expired or revoked server-side: keep an exam in progress for this account and ask to log in again
setUnauthorizedHandler(() => handleExpiredSession(pinia, router))

app.mount('#app')
