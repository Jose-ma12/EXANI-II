import { reactive } from 'vue'

export const dialogState = reactive({
  open: false,
  message: '',
  // A notice has a single button
  notice: false,
  // True while <ConfirmDialog> is on screen to answer
  hosted: false,
})

let pending: ((ok: boolean) => void) | null = null

export function answerDialog(ok: boolean) {
  dialogState.open = false
  pending?.(ok)
  pending = null
}

function show(message: string, notice: boolean): Promise<boolean> {
  // Without the dialog component (isolated views) the browser one still asks: never proceed unasked
  if (!dialogState.hosted) {
    if (notice) window.alert(message)
    return Promise.resolve(notice || window.confirm(message))
  }
  answerDialog(false)
  Object.assign(dialogState, { open: true, message, notice })
  return new Promise((resolve) => { pending = resolve })
}

export const askConfirm = (message: string) => show(message, false)
export const showNotice = (message: string) => show(message, true)
