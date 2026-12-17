import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import router from './router'
import './style.css'
import 'katex/dist/katex.min.css'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)
app.use(router)

// apply persisted theme early
import { useExamStore } from './stores/examStore'
const store = useExamStore(pinia)
store.applyTheme()

app.mount('#app')
