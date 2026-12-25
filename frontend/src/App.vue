<script setup lang="ts">
import { RouterView, useRoute } from 'vue-router'
import { computed, watchEffect } from 'vue'
import AppNavbar from './components/common/AppNavbar.vue'
import AppFooter from './components/common/AppFooter.vue'
import ToastContainer from './components/common/ToastContainer.vue'
import ConfirmDialog from './components/common/ConfirmDialog.vue'
import { useExamStore } from './stores/examStore'

const route = useRoute()
const exam = useExamStore()
// Short pages keep the footer at the bottom. Inicio and the sign-in screens stay exactly as they were
const pinFooter = computed(() => !['setup', 'login', 'register'].includes(String(route.name)))
// Light palette of the inner screens (app-light.css). The sign-in screens and the privacy notice keep their own look
const innerScreen = computed(() => !!route.name && !['login', 'register', 'privacy'].includes(String(route.name)))
watchEffect(() => document.documentElement.classList.toggle('app-inner', innerScreen.value))
const hideChrome = computed(() => route.name === 'exam' && !!exam.attempt && (exam.attempt.status === 'active' || exam.attempt.status === 'paused'))
</script>

<template>
  <div class="app-canvas min-h-screen bg-app text-text-primary transition-colors light:bg-[radial-gradient(120%_60%_at_50%_0%,rgba(251,248,241,0.55),transparent_70%),linear-gradient(180deg,#E9D8B5_0%,#E0CBA0_100%)]" :class="pinFooter ? 'flex flex-col' : ''">
    <AppNavbar v-if="!hideChrome" />
    <div :class="pinFooter ? 'flex-1' : ''">
      <RouterView />
    </div>
    <AppFooter v-if="!hideChrome" />
    <ToastContainer />
    <ConfirmDialog />
  </div>
</template>