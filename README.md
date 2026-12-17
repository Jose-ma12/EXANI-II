# EXANI-II Simulador

Simulador web de práctica tipo EXANI-II (arquitectura `1.0.0`).

> Plataforma independiente con fines académicos. **No está afiliada, avalada ni vinculada al Ceneval.**
> El índice 700–1300 es orientativo y no corresponde a la fórmula psicométrica oficial.

## Arquitectura

| Capa | Tecnología |
| --- | --- |
| Backend | Node.js + Express 5 + TypeScript + Drizzle ORM + SQLite (`better-sqlite3`) |
| Frontend | Vue 3 + Vite + TypeScript + Pinia + Vue Router + Tailwind CSS |
| Auth | Sesión por cookie `HttpOnly` (`SameSite=Lax`, `Secure` solo en producción); token guardado como hash SHA-256 |
| Pruebas | Vitest + Supertest (backend) |

```
backend/
  src/
    config/env.ts        variables de entorno validadas con Zod
    db/                  esquema Drizzle, inicialización y seed idempotente
    middleware/          auth (requireAuth/optionalAuth/requireRole), rate limit, errores
    routes/              auth, attempts, reports, admin, catalog, health
    services/            armado de exámenes y calificación
    scripts/             importador CLI de reactivos
    tests/               pruebas de API
  data/                  base SQLite local (ignorada por git)
  uploads/               imágenes subidas por admin (ignoradas por git)
frontend/
  src/
    services/            apiClient (fetch con cookies) y servicios por dominio
    stores/              auth, exam (estado por usuario), toast
    components/          comunes (navbar, footer, toasts, reporte) y de examen
    views/               inicio, acceso, examen, resultados, login, registro, perfil, historial, admin, 404
```

## Requisitos

- Node.js 20 o superior
- npm

## Configuración

1. Copia `backend/.env.example` a `backend/.env`.
2. Ajusta los valores locales en `backend/.env` (nunca subas este archivo):

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto de la API (por defecto `3000`) |
| `DATABASE_URL` | Ruta de la base SQLite (por defecto `./data/exani.db`) |
| `FRONTEND_ORIGIN` | Origen permitido por CORS además de `localhost:5173` y `127.0.0.1:5173` |
| `ADMIN_API_KEY` | Clave para uso por CLI con el encabezado `x-admin-key` (no da acceso a usuarios) |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_DAYS` | Nombre y duración de la cookie de sesión |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Cuenta administradora creada por el seed |
| `SEED_STUDENT_EMAIL`, `SEED_STUDENT_PASSWORD` | Cuenta de estudiante creada por el seed |

Si una contraseña `SEED_*_PASSWORD` no está definida, el seed omite esa cuenta. Las cuentas ya existentes no se modifican.

## Instalación

```bash
cd backend && npm install
cd ../frontend && npm install
```

## Base de datos

```bash
cd backend
npm run db:push    # aplica el esquema Drizzle a backend/data/exani.db
npm run db:seed    # catálogo oficial, reactivos de ejemplo y usuarios seed (idempotente)
```

Importar reactivos desde JSON (`{ "questions": [...] }`):

```bash
cd backend
npm run import:questions -- ./ruta/archivo.json
```

## Desarrollo

```bash
# Terminal 1 — API en http://localhost:3000
cd backend && npm run dev

# Terminal 2 — App en http://localhost:5173 (proxy de /api y /uploads hacia :3000)
cd frontend && npm run dev
```

## Pruebas y calidad

```bash
cd backend
npx tsc --noEmit
npm run build
npm test

cd ../frontend
npx vue-tsc --noEmit
npm run build
```

## Credenciales locales

Las credenciales de prueba no están en el código: se leen de `backend/.env`
(`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` y `SEED_STUDENT_EMAIL` / `SEED_STUDENT_PASSWORD`).

## Roles

| Rol | Permisos |
| --- | --- |
| `student` | Presentar simulacros, ver su historial y perfil, reportar reactivos |
| `editor` | Lo anterior + panel `/admin` (cobertura, reactivos, lecturas, importador, reportes) |
| `admin` | Lo anterior + gestión de usuarios (rol y activación; no puede degradarse ni desactivarse a sí mismo) |

El registro público siempre crea cuentas `student`.

## API

| Método y ruta | Descripción |
| --- | --- |
| `GET /` | Información de la API |
| `GET /api/health`, `GET /api/catalog` | Estado y catálogo de áreas/módulos |
| `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout` | Sesión |
| `GET /api/auth/me`, `PATCH /api/auth/profile`, `PATCH /api/auth/password` | Cuenta actual |
| `GET /api/attempts` | Historial propio y métricas por área/subárea |
| `POST /api/attempts`, `GET /api/attempts/:id` | Crear y consultar intentos propios |
| `PATCH /api/attempts/:id/answers/:questionId`, `POST /api/attempts/:id/submit` | Responder y finalizar |
| `POST /api/reports` | Reportar un reactivo |
| `/api/admin/*` | Estadísticas, reactivos, lecturas, importación, reportes, usuarios y subida de imágenes |

## Reglas del simulador

- Áreas transversales siempre incluidas (Comprensión lectora, Redacción indirecta, Pensamiento matemático).
- Módulos: **Premedicina** se presenta sola (48 reactivos); **Ciencias experimentales + Ciencias sociales** solo juntas; el resto, exactamente 2 módulos específicos.
- Sin penalización por respuestas incorrectas.
- Inglés es diagnóstico y no suma al índice: *Satisfactorio* con 60 % o más, *Aún no satisfactorio* por debajo.
- La API no expone `correctOption`, `isCorrect` ni `explanation` mientras el intento esté abierto (`in_progress` o `paused`).
- La expiración del tiempo se valida en el servidor; guardar respuestas en un intento cerrado devuelve `409`.
- Imágenes de reactivos: PNG, JPEG o WEBP de hasta 3 MB, guardadas con nombre UUID y validadas por firma de archivo.
