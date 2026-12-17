# EXANI-II Simulador

Simulador web de práctica tipo EXANI-II (arquitectura `1.0.0`).

> Plataforma independiente con fines académicos. **No está afiliada, avalada ni vinculada al Ceneval.**
> El índice 700–1300 es orientativo y no corresponde a la fórmula psicométrica oficial. Todos los reactivos
> y lecturas del banco son originales; no reproducen preguntas reales del examen.

## Arquitectura

| Capa | Tecnología |
| --- | --- |
| Backend | Node.js + Express 5 + TypeScript + Cloud Firestore (`firebase-admin`) |
| Frontend | Vue 3 + Vite + TypeScript + Pinia + Vue Router + Tailwind CSS + KaTeX |
| Auth | `bcryptjs` + sesiones en Firestore + cookie `HttpOnly` (`SameSite=Lax`, `Secure` en producción). No usa Firebase Auth |
| Pruebas | Vitest + Supertest sobre un Firestore en memoria (no toca ningún proyecto real) |
| Despliegue | Un solo Web Service en Render: Express sirve `/api` y el frontend compilado (`frontend/dist`) |

```
package.json             scripts de la raíz (install:all, build, start)
backend/
  src/
    config/env.ts        variables de entorno validadas con Zod
    db/                  firebase.ts, colecciones, catálogo, seed y Firestore en memoria (pruebas)
    db/questions/        banco de reactivos originales: un JSON por área o módulo
    middleware/          auth (requireAuth/requireRole + caché de sesiones), rate limit, errores
    routes/              auth, attempts, reports, admin, catalog, health
    services/            banco en memoria, armado de exámenes, calificación, usuarios y escritura de reactivos
    scripts/             seedQuestions (banco completo) e importQuestions (JSON suelto)
    tests/               pruebas de API
  data/                  base SQLite antigua (solo respaldo local; ignorada por git, ya no se usa)
frontend/
  src/                   vistas, componentes, stores y servicios
```

## Modelo de datos en Firestore

| Colección | Documento | Contenido |
| --- | --- | --- |
| `users` | id numérico | Perfil, rol y hash de contraseña |
| `user_emails` | correo en minúsculas | `{ user_id }`: garantiza correos únicos (se crea en la misma transacción que el usuario) |
| `sessions` | SHA-256 del token | Usuario y expiración de la sesión |
| `counters` | `users`, `question_reports` | Contadores para ids numéricos |
| `areas` | slug | Área o módulo del catálogo con sus subáreas embebidas |
| `passages` | slug (estable) | Lecturas compartidas |
| `questions` | slug (estable) | Reactivo con sus 3 opciones embebidas (`is_correct`, `explanation`) |
| `attempts` | UUID | Intento con sus preguntas, orden de opciones y respuestas embebidas en `items` |
| `question_reports` | id numérico | Reportes de reactivos |

Los campos conservan los nombres en `snake_case` del esquema anterior, por lo que los contratos JSON del frontend no cambiaron.

### Uso eficiente de la cuota gratuita (plan Spark: 50 000 lecturas/día)

- El catálogo, las lecturas y los reactivos se leen una vez al iniciar y quedan en memoria. Armar simulacros, calificar, `/api/catalog` y la cobertura del panel no leen Firestore. Las altas, ediciones, archivados e importaciones de `/admin` actualizan esa caché directamente.
- Cada intento es un solo documento: abrir un examen cuesta 1 lectura y guardar una respuesta, 1 lectura + 1 escritura.
- Las sesiones se guardan en caché 60 s, en lugar de leer sesión y usuario en cada petición.
- `GET /api/health` responde solo el estado del proceso y **no consulta Firestore**, aunque Render lo revise constantemente.
- Si ejecutas `npm run seed:questions` mientras el servidor ya corre, recarga su caché con `POST /api/admin/cache/reload` (solo administradores) o reinicia el servicio.

## Configuración

1. Copia `backend/.env.example` a `backend/.env` (nunca lo subas a git).
2. En Firebase: **Configuración del proyecto → Cuentas de servicio → Generar nueva clave privada**. Guarda el `.json` fuera del repositorio.
3. Define las credenciales de **una** de estas formas:
   - `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY`. La clave va en una línea con los saltos escritos como `\n`; el servidor los convierte.
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: el JSON completo en una sola línea.

| Variable | Uso |
| --- | --- |
| `NODE_ENV` | `development`, `test` o `production` |
| `PORT` | Puerto (Render lo asigna) |
| `FRONTEND_ORIGIN` | Origen permitido por CORS además del propio dominio y `localhost:5173` |
| `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY` | Cuenta de servicio de Firestore |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Alternativa: el JSON completo |
| `ADMIN_API_KEY` | Opcional: acceso por CLI con el encabezado `x-admin-key` |
| `SESSION_COOKIE_NAME`, `SESSION_TTL_DAYS` | Cookie de sesión |
| `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `SEED_STUDENT_EMAIL`, `SEED_STUDENT_PASSWORD` | Cuentas creadas por `npm run db:seed` |

- **Sin credenciales fuera de producción:** el backend usa un Firestore en memoria (con aviso en consola) y carga el banco de reactivos para que la app funcione localmente.
- **Sin credenciales en producción:** `/api/health` sigue respondiendo y las rutas de datos devuelven `503`.

## Instalación, datos y desarrollo

```bash
npm run install:all                      # backend/ y frontend/

cd backend
npm run db:seed                          # catálogo (22 áreas/módulos) y cuentas semilla; idempotente
npx tsx src/scripts/seedQuestions.ts --dry-run   # valida el banco y muestra la tabla de cobertura
npm run seed:questions                   # sube lecturas y reactivos (WriteBatch de 400); idempotente
npm run dev                              # API en http://localhost:3000

cd ../frontend && npm run dev            # App en http://localhost:5173
```

`seed:questions` valida cada lectura y reactivo con los esquemas Zod de `examSchemas.ts`:

- slugs de área y subárea;
- exactamente 3 opciones (A, B y C) con una sola correcta;
- explicaciones obligatorias;
- sin slugs ni enunciados repetidos.

Si algo falla, aborta sin escribir. Nunca borra usuarios, sesiones, intentos ni reportes.

Para importar un JSON suelto (`{ "questions": [...] }`): `npm run import:questions -- ./archivo.json`.

### Banco de reactivos

Hay 22 archivos en `backend/src/db/questions/` con **576 reactivos originales** y 12 lecturas compartidas. Cubren la cuota completa de cada área y módulo:

- **Áreas:** 30 reactivos en cada área transversal y 30 en el diagnóstico de inglés.
- **Módulos:** 24 por módulo, salvo Premedicina, que tiene 48.

Los reactivos usan LaTeX (`$...$`), tablas HTML limpias y, cuando hace falta, SVG sencillo. `MathText.vue` los sanea con DOMPurify y bloquea `script`, `foreignObject`, enlaces, imágenes externas y atributos `on*`.

### Imágenes

En producción **no se guardan archivos** en el servidor, porque el disco de Render es efímero. `POST /api/admin/uploads` responde `501` con una explicación, y el panel muestra un aviso. En su lugar, los reactivos usan:

- texto;
- LaTeX;
- tablas;
- SVG inline;
- una URL HTTPS externa opcional.

En desarrollo, la subida a `backend/uploads/` sigue funcionando.

## Pruebas y calidad

```bash
cd backend && npx tsc --noEmit && npm run build && npm test
cd ../frontend && npx vue-tsc --noEmit && npm run build
cd .. && npm run build
```

`npm test` usa `FIRESTORE_IN_MEMORY=true`: un Firestore en memoria que implementa el subconjunto del API usado por el backend (transacciones, lotes, consultas y `count()`) y cuenta las lecturas. Nunca se conecta a un proyecto real.

## Despliegue en Render

| Ajuste | Valor |
| --- | --- |
| Tipo | Web Service, raíz del repositorio |
| Build command | `npm run install:all && npm run build` |
| Start command | `npm start` |
| Health check path | `/api/health` |

Variables de entorno (solo nombres; los valores se capturan en el panel de Render):

- `NODE_ENV=production`
- `FRONTEND_ORIGIN` (URL pública de Render)
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL` y `FIREBASE_PRIVATE_KEY`, o bien `FIREBASE_SERVICE_ACCOUNT_JSON`
- `SEED_ADMIN_EMAIL` y `SEED_ADMIN_PASSWORD`
- opcionales: `ADMIN_API_KEY`, `SEED_STUDENT_EMAIL`, `SEED_STUDENT_PASSWORD`, `SESSION_COOKIE_NAME` y `SESSION_TTL_DAYS`

Al arrancar, el servidor siembra el catálogo y las cuentas solo si la colección `areas` está vacía (1 lectura) y luego carga el banco en memoria. El banco de reactivos se sube una vez desde tu equipo con `npm run seed:questions`.

## Roles

| Rol | Permisos |
| --- | --- |
| `student` | Presentar simulacros, ver su historial y perfil, reportar reactivos |
| `editor` | Lo anterior + panel `/admin` (cobertura, reactivos, lecturas, importador, reportes) |
| `admin` | Lo anterior + gestión de usuarios y recarga de la caché del banco |

## Reglas del simulador

- Áreas transversales siempre incluidas (Comprensión lectora, Redacción indirecta, Pensamiento matemático).
- **Premedicina** se presenta sola (48 reactivos); **Ciencias experimentales + Ciencias sociales**, solo juntas; el resto, exactamente 2 módulos específicos.
- Sin penalización por respuestas incorrectas. Inglés es diagnóstico (*Satisfactorio* con 60 % o más).
- La API nunca expone `correctOption`, `isCorrect` ni `explanation` mientras el intento esté abierto.
- La expiración del tiempo se valida en el servidor; guardar respuestas en un intento cerrado devuelve `409`.
