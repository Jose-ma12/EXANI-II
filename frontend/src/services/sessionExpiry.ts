import type { Pinia } from 'pinia'
import type { Router } from 'vue-router'
import { useAuthStore } from '../stores/authStore'
import { useExamStore } from '../stores/examStore'

/** Session expired or revoked server-side: keep or drop the local exam and ask to log in again. */
export function handleExpiredSession(pinia: Pinia, router: Router) {
  const auth = useAuthStore(pinia)
  const store = useExamStore(pinia)
  if (!auth.user) return
  if (store.hasUnsavedWork()) {
    // Saved under this account before auth.user changes the storage key; logging in again restores the
    // exam and sends what is pending (or submits it, if its time ran out meanwhile)
    store.suspendForExpiredSession()
    auth.setUser(null)
  } else {
    store.clearForLogout()
    auth.clearLocal()
  }
  const current = router.currentRoute.value
  if (current.meta.requiresAuth) void router.replace({ name: 'login', query: { redirect: current.fullPath } })
}
