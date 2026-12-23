<script setup lang="ts">
import { RouterLink } from 'vue-router'
import { useAuthStore } from '../stores/authStore'
import { PRIVACY_NOTICE } from '../data/privacy'

const auth = useAuthStore()
</script>

<template>
  <main class="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
    <article class="card p-6 sm:p-8">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Aviso de privacidad</p>
      <h1 class="mt-2 flex flex-wrap items-center gap-3 text-2xl font-bold text-text-primary dark:text-text-primary">
        Aviso de privacidad del simulador EXANI-II
        <span v-if="PRIVACY_NOTICE.isDraft" class="rounded-md border border-amber-400 bg-amber-50 px-2 py-0.5 text-xs font-bold uppercase tracking-widest text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">Borrador</span>
      </h1>
      <p class="mt-1 text-xs text-slate-500 dark:text-text-secondary">Versión {{ PRIVACY_NOTICE.version }}</p>
      <p v-if="PRIVACY_NOTICE.isDraft" role="note" class="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
        <strong>BORRADOR.</strong> Este aviso todavía tiene espacios por llenar (entre corchetes) y no ha sido revisado legalmente. No debe considerarse definitivo hasta completarlo.
      </p>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">1. Responsable</h2>
        <p>[RESPONSABLE] es responsable del tratamiento de los datos personales que se recaban en este simulador. Para cualquier duda o solicitud puedes escribir a [CORREO DE CONTACTO].</p>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">2. Datos que recabamos</h2>
        <ul class="list">
          <li><strong>Cuenta:</strong> nombre, correo electrónico, contraseña (solo se guarda cifrada con un hash; nadie puede leerla), folio asignado, rol, carrera objetivo y módulos preferidos, si los indicas, además de la fecha y la versión de este aviso que aceptaste al registrarte.</li>
          <li><strong>Práctica:</strong> los intentos que realizas, tus respuestas, marcas de revisión, tiempos y resultados por área y subárea.</li>
          <li><strong>Grupos:</strong> si te unes al grupo de un docente, tu pertenencia a ese grupo, las prácticas asignadas y las notas que el docente escriba sobre tu avance.</li>
          <li><strong>Reportes:</strong> los reportes de errores en reactivos que envíes (motivo y comentarios).</li>
          <li><strong>Sesión:</strong> una cookie de sesión necesaria para mantenerte conectado. En tu navegador se guarda además, de forma local, el avance del examen en curso y tus preferencias (por ejemplo, el modo oscuro).</li>
        </ul>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">3. Para qué los usamos</h2>
        <ul class="list">
          <li>Crear y proteger tu cuenta y mantener tu sesión.</li>
          <li>Aplicar los simulacros y prácticas, calificarlos y mostrarte tu historial y tu progreso.</li>
          <li>Permitir que el docente de un grupo al que te uniste vea tu avance y te asigne prácticas.</li>
          <li>Corregir los reactivos que se reporten con errores.</li>
        </ul>
        <p>No usamos tus datos con fines publicitarios ni los vendemos. Este simulador es independiente y no está afiliado al Ceneval.</p>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">4. Con quién se comparten</h2>
        <p>Los datos se almacenan en servicios de infraestructura de terceros que actúan como encargados: la base de datos (Google Cloud Firestore) y el alojamiento de la aplicación. Solo los docentes de los grupos a los que te unes y los administradores de la plataforma pueden consultar tu información dentro del simulador.</p>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">5. Cuánto tiempo los conservamos</h2>
        <ul class="list">
          <li>Los datos de tu cuenta, tus intentos y tu pertenencia a grupos se conservan mientras tu cuenta exista.</li>
          <li>Las sesiones caducan automáticamente y se eliminan al cerrar sesión.</li>
          <li>Al eliminar tu cuenta se borran de inmediato tus datos. De los reportes de reactivos que enviaste solo se conserva el motivo, sin tu cuenta, tu intento ni tus comentarios, porque sirve para corregir el banco de preguntas.</li>
          <li>Las copias de respaldo de la base de datos, si existen, se conservan por [PLAZO DE CONSERVACIÓN DE RESPALDOS].</li>
        </ul>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">6. Cómo eliminar tus datos</h2>
        <p>
          Puedes eliminar tu cuenta y tus datos en cualquier momento desde <strong>Perfil → Eliminar cuenta</strong>; se te pedirá tu contraseña y una doble confirmación.
          Si eres docente, primero archiva y elimina tus grupos desde el panel docente; si eres el único administrador, asigna ese rol a otra cuenta. También puedes solicitar el acceso, la rectificación o la eliminación de tus datos escribiendo a [CORREO DE CONTACTO].
        </p>
      </section>

      <section class="mt-6 space-y-2">
        <h2 class="section-title">7. Cambios a este aviso</h2>
        <p>Cualquier cambio a este aviso se publicará en esta misma página. Última actualización: [FECHA].</p>
      </section>

      <div class="mt-8 border-t border-border-subtle pt-4 text-sm dark:border-border-subtle">
        <RouterLink v-if="auth.isAuthenticated" to="/perfil" class="font-medium text-brand-700 hover:underline dark:text-brand-400">Volver a mi perfil</RouterLink>
        <RouterLink v-else :to="{ name: 'register' }" class="font-medium text-brand-700 hover:underline dark:text-brand-400">Volver a crear cuenta</RouterLink>
      </div>
    </article>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white text-sm leading-relaxed text-slate-700 shadow-sm dark:border-border-subtle dark:bg-surface dark:text-slate-200; }
.section-title { @apply text-base font-semibold text-text-primary dark:text-text-primary; }
.list { @apply list-disc space-y-1.5 pl-5; }
</style>
