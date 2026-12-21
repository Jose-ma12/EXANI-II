import { defineStore } from 'pinia'

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastItem { id: number; kind: ToastKind; message: string }

let seq = 1
const timers = new Map<number, number>()

function clearTimer(id: number) {
  const timer = timers.get(id)
  if (timer !== undefined) window.clearTimeout(timer)
  timers.delete(id)
}

export const useToastStore = defineStore('toast', {
  state: () => ({ items: [] as ToastItem[] }),
  actions: {
    push(message: string, kind: ToastKind = 'info', ms = 3500) {
      const existing = this.items.find((t) => t.message === message && t.kind === kind)
      const id = existing?.id ?? seq++
      clearTimer(id)
      if (!existing) this.items.push({ id, kind, message })
      timers.set(id, window.setTimeout(() => this.remove(id), ms))
    },
    success(message: string) { this.push(message, 'success') },
    error(message: string) { this.push(message, 'error', 5000) },
    info(message: string) { this.push(message, 'info') },
    remove(id: number) {
      clearTimer(id)
      this.items = this.items.filter((t) => t.id !== id)
    },
  },
})
