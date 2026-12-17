<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; subtitle: string }>()
</script>

<template>
  <main class="auth-stage">
    <!--
      The card is always dark and translucent, so it carries the `dark` class: every
      `dark:` utility inside (labels, inputs, PasswordField, errors) applies in both themes.
    -->
    <section class="auth-card dark">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-400">{{ eyebrow }}</p>
      <h1 class="mt-2 text-2xl font-bold text-slate-100">{{ title }}</h1>
      <p class="mt-1 text-sm text-slate-300">{{ subtitle }}</p>
      <div class="mt-6">
        <slot />
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-stage {
  width: 100%;
  min-height: calc(100vh - 140px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem 1rem;
  overflow: hidden;
  background-color: #ffffff;
  background-image: url('/jaguar-bg.png');
  background-position: center;
  background-repeat: no-repeat;
  background-size: contain;
}
.auth-card {
  width: min(100%, 400px);
  padding: 1.75rem;
  border-radius: 16px;
  background: rgba(10, 17, 30, 0.72);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35);
}
</style>
