# EXANI-II Simulador

Simulador web de práctica tipo EXANI-II (arquitectura `1.0.0`).

> Plataforma independiente con fines académicos. **No está afiliada, avalada ni vinculada al Ceneval.**
> El índice 700–1300 es orientativo y no corresponde a la fórmula psicométrica oficial.

## Arquitectura

| Capa | Tecnología |
| --- | --- |
| Backend | Node.js + Express 5 + TypeScript + Drizzle ORM + PostgreSQL (`pg`) |
| Frontend | Vue 3 + Vite + TypeScript + Pinia + Vue Router + Tailwind CSS |
| Auth | Sesión por cookie `HttpOnly` (`SameSite=Lax`, `Secure` solo en producción); token guardado como hash SHA-256 |
| Pruebas | Vitest + Supertest (backend) sobre PostgreSQL en memoria (PGlite) o un PostgreSQL real |
| Despliegue | Un solo Web Service (Render/Railway): Express sirve `/api`, `/uploads` y el frontend compilado |

```
package.json             scripts de la raíz (install:all, build, start) para desplegar un solo servicio
backend/
  src/
    config/env.ts        variables de entorno validadas con Zod
    db/                  esquema Drizzle (pg-core), pool de PostgreSQL y seed idempotente
    middleware/          auth (requireAuth/optionalAuth/requireRole), rate limit, errores
    routes/              auth, attempts, reports, admin, catalog, health
    services/            armado de exámenes, calificación y almacenamiento de imágenes
    scripts/             importador CLI de reactivos
    tests/               pruebas de API
  data/                  base SQLite antigua (solo respaldo local; ignorada por git, ya no se usa)
  uploads/               imágenes subidas en local cuando no hay Supabase Storage (ignoradas por git)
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
- PostgreSQL 14 o superior (local, Docker o Supabase)

## Configuración

1. Copia `backend/.env.example` a `backend/.env`.
2. Ajusta los valores locales en `backend/.env` (nunca subas este archivo):

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto del servidor (por defecto `3000`; Render/Railway lo asignan solos) |
| `NODE_ENV` | `development`, `test` o `production` (activa `trust proxy`, cookies `Secure` y el aviso de almacenamiento) |
| `DATABASE_URL` | URL de PostgreSQL: `postgres://usuario:contraseña@host:5432/base` |
| `DATABASE_SSL` | Opcional: `true` fuerza SSL, `false` lo desactiva. Por defecto se usa SSL en cualquier host que no sea `localhost` |
| `DB_POOL_MAX` | Conexiones máximas del pool por instancia (por defecto `10`) |
| `FRONTEND_ORIGIN` | Origen permitido por CORS además de `localhost:5173`, `127.0.0.1:5173` y el propio dominio del servidor |
| `ADMIN_API_KEY` | Clave para uso por CLI con el encabezado `x-admin-key` (no da acceso a usuarios) |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_DAYS` | Nombre y duración de la cookie de sesión |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Cuenta administradora creada por el seed |
| `SEED_STUDENT_EMAIL`, `SEED_STUDENT_PASSWORD` | Cuenta de estudiante creada por el seed |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Opcionales: guardan las imágenes de reactivos en Supabase Storage (bucket público). Sin ellas se usa `backend/uploads/` |

Si una contraseña `SEED_*_PASSWORD` no está definida, el seed omite esa cuenta. Las cuentas ya existentes no se modifican.

`backend/.env` se carga aunque el servidor se inicie desde la raíz; las variables definidas en el panel del hosting tienen prioridad.

## Instalación

```bash
npm run install:all      # desde la raíz: instala backend/ y frontend/
```

## Base de datos

Necesitas un PostgreSQL. Ejemplo local con Docker:

```bash
docker run -d --name exani-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=exani -p 5432:5432 postgres:16
```

```bash
cd backend
npm run db:push    # aplica el esquema Drizzle a la base de DATABASE_URL
npm run db:seed    # catálogo oficial, reactivos de ejemplo y usuarios seed (idempotente)
```

El servidor también crea las tablas que falten (`CREATE TABLE IF NOT EXISTS`) y ejecuta el seed al arrancar, así que un despliegue nuevo funciona sin pasos manuales. La antigua base `backend/data/exani.db` (SQLite) se conserva como respaldo, pero **no se migra automáticamente**.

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

Para probar el modo de un solo servicio en local: `npm run build` y luego `npm start` desde la raíz (todo en http://localhost:3000).

## Pruebas y calidad

```bash
cd backend
npx tsc --noEmit
npm run build
npm test

cd ../frontend
npx vue-tsc --noEmit
npm run build

cd ..
npm run build            # compila frontend y backend
```

`npm test` no necesita un servidor PostgreSQL: por defecto usa **PGlite** (PostgreSQL compilado a WASM, en memoria).
Para correr las pruebas contra un PostgreSQL real, define `TEST_DATABASE_URL`:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/exani_test npm test
```

> ⚠️ Las pruebas **vacían** las tablas de usuarios, sesiones, intentos y reportes de esa base. Usa una base dedicada, nunca la de producción.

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
| `GET /api` | Información de la API (`GET /` sirve el frontend cuando existe `frontend/dist`) |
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

## Despliegue (Supabase + Render o Railway)

Un solo Web Service ejecuta Express, que sirve la API (`/api`), las imágenes locales (`/uploads`) y el frontend compilado (`frontend/dist`, con fallback SPA para rutas como `/login`). Al ser el mismo dominio, la cookie de sesión funciona con `SameSite=Lax` sin configuración extra.

### 1. Base de datos en Supabase

1. Crea un proyecto en Supabase.
2. En **Connect**, copia la cadena del **Session pooler** (puerto `5432`, compatible con IPv4). Esa va en `DATABASE_URL`.
3. Opcional, para imágenes: en **Storage** crea un bucket **público** (por ejemplo `question-images`) y copia la *service role key* desde **Project Settings → API**.

### 2. Web Service

| Ajuste | Valor |
| --- | --- |
| Root directory | raíz del repositorio |
| Build command | `npm run install:all && npm run build` |
| Start command | `npm start` |
| Health check | `/api/health` |
| Node | 20 o superior |

`install:all` usa `--include=dev` porque TypeScript, Vite y `vue-tsc` son dependencias de desarrollo y se necesitan para compilar aunque `NODE_ENV=production`.

### 3. Variables de entorno (solo nombres; los valores van en el panel del hosting)

| Variable | Obligatoria | Nota |
| --- | --- | --- |
| `NODE_ENV` | Sí | `production` |
| `DATABASE_URL` | Sí | Cadena de conexión de Supabase (Session pooler) |
| `FRONTEND_ORIGIN` | Sí | URL pública del servicio, p. ej. `https://<tu-app>.onrender.com` |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD` | Sí | Cuenta administradora inicial (contraseña larga y única) |
| `SEED_STUDENT_EMAIL`, `SEED_STUDENT_PASSWORD` | No | Si se omite la contraseña, no se crea la cuenta demo |
| `ADMIN_API_KEY` | No | Solo si usarás la API de administración por CLI |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_DAYS` | No | Por defecto `exani_session` y `14` |
| `DB_POOL_MAX` | No | Por defecto `10`; respeta el límite de conexiones del plan de Supabase |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET` | Recomendadas | Sin ellas las imágenes se guardan en el disco efímero del servicio y se pierden en cada deploy |
| `PORT` | No | Render y Railway lo asignan automáticamente |

### 4. Esquema y datos iniciales

El servidor crea las tablas y ejecuta el seed en cada arranque (idempotente). Para hacerlo a mano contra la base en la nube desde tu equipo:

```bash
cd backend
DATABASE_URL="<cadena de Supabase>" npm run db:push
DATABASE_URL="<cadena de Supabase>" SEED_ADMIN_PASSWORD="<contraseña>" npm run db:seed
```
