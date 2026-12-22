<script setup lang="ts">
import { RouterView, useRoute } from 'vue-router'
import { computed } from 'vue'
import AppNavbar from './components/common/AppNavbar.vue'
import AppFooter from './components/common/AppFooter.vue'
import ToastContainer from './components/common/ToastContainer.vue'
import { useExamStore } from './stores/examStore'

const route = useRoute()
const exam = useExamStore()
const hideChrome = computed(() => route.name === 'exam' && !!exam.attempt && (exam.attempt.status === 'active' || exam.attempt.status === 'paused'))
</script>

<template>
  <div class="min-h-screen bg-app text-text-primary transition-colors light:bg-[radial-gradient(120%_60%_at_50%_0%,rgba(251,248,241,0.55),transparent_70%),linear-gradient(180deg,#E9D8B5_0%,#E0CBA0_100%)]">
    <AppNavbar v-if="!hideChrome" />
    <RouterView />
    <AppFooter v-if="!hideChrome" />
    <ToastContainer />
  </div>
</template>