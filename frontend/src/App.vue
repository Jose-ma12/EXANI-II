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
  <div class="min-h-screen bg-app text-text-primary transition-colors">
    <AppNavbar v-if="!hideChrome" />
    <RouterView />
    <AppFooter v-if="!hideChrome" />
    <ToastContainer />
  </div>
</template>