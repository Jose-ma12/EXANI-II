import { defineStore } from 'pinia'

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastItem { id: number; kind: ToastKind; message: string }

let seq = 1
export const useToastStore = defineStore('toast', {
  state: () => ({ items: [] as ToastItem[] }),
  actions: {
    push(message: string, kind: ToastKind = 'info', ms = 3500) {
      const id = seq++
      this.items.push({ id, kind, message })
      window.setTimeout(() => this.remove(id), ms)
    },
    success(message: string) { this.push(message, 'success') },
    error(message: string) { this.push(message, 'error', 4500) },
    info(message: string) { this.push(message, 'info') },
    remove(id: number) { this.items = this.items.filter((t) => t.id !== id) },
  },
})