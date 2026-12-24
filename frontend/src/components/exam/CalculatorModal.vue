<script setup lang="ts">
import { ref } from 'vue'
import { X, Delete } from '@lucide/vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()

const display = ref('0')
const previous = ref<number | null>(null)
const operator = ref<string | null>(null)
const waitingForOperand = ref(false)
const error = ref(false)
// True once a number is entered after the last operator (digit, point, √, %, sign change)
const hasNewOperand = ref(true)

/** Hides floating point noise such as 0.30000000000000004. */
function round(value: number) {
  return parseFloat(value.toPrecision(12))
}

function inputDigit(digit: string) {
  hasNewOperand.value = true
  if (error.value) {
    display.value = digit
    error.value = false
    return
  }
  if (waitingForOperand.value) {
    display.value = digit
    waitingForOperand.value = false
    return
  }
  display.value = display.value === '0' ? digit : display.value + digit
}

function inputDot() {
  hasNewOperand.value = true
  if (error.value || waitingForOperand.value) {
    error.value = false
    display.value = '0.'
    waitingForOperand.value = false
    return
  }
  if (!display.value.includes('.')) display.value += '.'
}

function clearAll() {
  display.value = '0'
  previous.value = null
  operator.value = null
  waitingForOperand.value = false
  error.value = false
  hasNewOperand.value = true
}

function backspace() {
  if (waitingForOperand.value || error.value) return
  if (display.value.length <= 1 || (display.value.length === 2 && display.value.startsWith('-'))) {
    display.value = '0'
  } else {
    display.value = display.value.slice(0, -1)
  }
}

function toggleSign() {
  if (error.value) return
  const val = parseFloat(display.value)
  if (val === 0) return
  display.value = String(-val)
  hasNewOperand.value = true
}

function percent() {
  if (error.value) return
  const val = parseFloat(display.value)
  display.value = String(val / 100)
  hasNewOperand.value = true
  waitingForOperand.value = true
}

function sqrt() {
  if (error.value) return
  const val = parseFloat(display.value)
  if (val < 0) {
    display.value = 'Error'
    error.value = true
    return
  }
  display.value = String(round(Math.sqrt(val)))
  hasNewOperand.value = true
  waitingForOperand.value = true
}

function performOperation(nextOperator: string) {
  // Two operators in a row: the second one only replaces the first
  if (previous.value !== null && operator.value && !hasNewOperand.value) {
    operator.value = nextOperator
    return
  }
  const inputValue = parseFloat(display.value)
  if (previous.value === null) {
    previous.value = inputValue
  } else if (operator.value) {
    const result = calculate(previous.value, inputValue, operator.value)
    if (result === null) {
      display.value = 'Error'
      error.value = true
      previous.value = null
      operator.value = null
      waitingForOperand.value = true
      return
    }
    display.value = String(round(result))
    previous.value = round(result)
  }
  waitingForOperand.value = true
  operator.value = nextOperator
  hasNewOperand.value = false
}

function calculate(left: number, right: number, op: string): number | null {
  switch (op) {
    case '+': return left + right
    case '-': return left - right
    case '*': return left * right
    case '/': return right === 0 ? null : left / right
    default: return right
  }
}

function equals() {
  const inputValue = parseFloat(display.value)
  if (previous.value === null || !operator.value) return
  const result = calculate(previous.value, inputValue, operator.value)
  if (result === null) {
    display.value = 'Error'
    error.value = true
  } else {
    display.value = String(round(result))
  }
  previous.value = null
  operator.value = null
  waitingForOperand.value = true
  hasNewOperand.value = true
}

function handleOp(op: string) {
  if (error.value) return
  performOperation(op)
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" @click.self="emit('close')">
    <div class="w-full max-w-sm rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" role="dialog" aria-modal="true" aria-label="Calculadora básica">
      <div class="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-700">
        <div>
          <h3 class="text-base font-semibold text-slate-900 dark:text-slate-100">Calculadora básica</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Material de apoyo permitido</p>
        </div>
        <button type="button" class="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" @click="emit('close')" aria-label="Cerrar">
          <X class="h-5 w-5" />
        </button>
      </div>
      <div class="p-4">
        <div class="mb-3 rounded-lg bg-slate-100 px-4 py-4 text-right dark:bg-slate-800">
          <div class="min-h-[1.25rem] text-xs text-slate-500 dark:text-slate-400">
            <span v-if="previous !== null && operator">{{ previous }} {{ operator }}</span>
          </div>
          <div class="overflow-x-auto whitespace-nowrap font-mono text-3xl font-semibold text-slate-900 dark:text-slate-100">{{ display }}</div>
        </div>

        <div class="grid grid-cols-4 gap-2">
          <button class="calc-btn calc-fn" @click="clearAll">C</button>
          <button class="calc-btn calc-fn" @click="backspace" aria-label="Retroceso"><Delete class="mx-auto h-5 w-5" /></button>
          <button class="calc-btn calc-fn" @click="percent">%</button>
          <button class="calc-btn calc-op" @click="handleOp('/')">÷</button>

          <button class="calc-btn" @click="inputDigit('7')">7</button>
          <button class="calc-btn" @click="inputDigit('8')">8</button>
          <button class="calc-btn" @click="inputDigit('9')">9</button>
          <button class="calc-btn calc-op" @click="handleOp('*')">×</button>

          <button class="calc-btn" @click="inputDigit('4')">4</button>
          <button class="calc-btn" @click="inputDigit('5')">5</button>
          <button class="calc-btn" @click="inputDigit('6')">6</button>
          <button class="calc-btn calc-op" @click="handleOp('-')">−</button>

          <button class="calc-btn" @click="inputDigit('1')">1</button>
          <button class="calc-btn" @click="inputDigit('2')">2</button>
          <button class="calc-btn" @click="inputDigit('3')">3</button>
          <button class="calc-btn calc-op" @click="handleOp('+')">+</button>

          <button class="calc-btn calc-fn" @click="sqrt">√</button>
          <button class="calc-btn" @click="inputDigit('0')">0</button>
          <button class="calc-btn" @click="inputDot">.</button>
          <button class="calc-btn calc-eq" @click="equals">=</button>
        </div>
        <button class="calc-btn calc-fn mt-2 w-full" @click="toggleSign">+/− Cambiar signo</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.calc-btn {
  @apply rounded-lg border border-slate-200 bg-white px-3 py-3 text-base font-semibold text-slate-800 transition hover:bg-slate-50 active:scale-[0.99] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700;
}
.calc-op {
  @apply bg-brand-50 text-brand-800 border-brand-200 dark:bg-brand-950/30 dark:text-brand-300 dark:border-brand-900;
}
.calc-fn {
  @apply bg-slate-50 text-slate-700 dark:bg-slate-800/80 dark:text-slate-200;
}
.calc-eq {
  @apply bg-brand-700 text-on-primary border-brand-700 hover:bg-brand-800 dark:bg-brand-600 dark:border-brand-600 dark:hover:bg-brand-500 light:border-brand-navy light:bg-brand-navy light:hover:bg-[#162C59];
}
</style>
