import { defineStore } from 'pinia'
import { authService, type AuthUser } from '../services/authService'
import { clearClientSession } from '../services/apiClient'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as AuthUser | null,
    hydrated: false,
    loading: false,
  }),
  getters: {
    isAuthenticated: (s) => !!s.user,
    isAdmin: (s) => s.user?.role === 'admin',
    isEditor: (s) => s.user?.role === 'editor' || s.user?.role === 'admin',
    isStudent: (s) => s.user?.role === 'student',
    isTeacher: (s) => s.user?.role === 'teacher' || s.user?.role === 'admin',
  },
  actions: {
    async hydrate() {
      if (this.hydrated) return
      this.loading = true
      try {
        const res = await authService.me()
        this.user = res.user
      } catch {
        this.user = null
      } finally {
        this.loading = false
        this.hydrated = true
      }
    },
    async login(payload: { email: string; password: string }) {
      const res = await authService.login(payload)
      this.user = res.user
      this.hydrated = true
      return res.user
    },
    async register(payload: { name: string; email: string; password: string; acceptedPrivacy: true; targetCareer?: string; defaultModuleSlugs?: string[] | null }) {
      const res = await authService.register(payload)
      this.user = res.user
      this.hydrated = true
      return res.user
    },
    async logout() {
      try { await authService.logout() } catch { /* ignore */ }
      this.user = null
      this.hydrated = true
      clearClientSession()
    },
    setUser(user: AuthUser | null) {
      this.user = user
      this.hydrated = true
    },
    clearLocal() {
      this.user = null
      this.hydrated = true
      clearClientSession()
    },
  },
})