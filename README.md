# EXANI-II Simulador

Simulador web de práctica tipo EXANI-II (arquitectura `1.0.0`).

> Plataforma independiente con fines académicos. **No está afiliada, avalada ni vinculada al Ceneval.**
> El índice 700–1300 es orientativo y no corresponde a la fórmula psicométrica oficial. Todos los reactivos
> y lecturas del banco son originales; no reproducen preguntas reales del examen.

## Demo y capturas

- **Aplicación:** [URL DE LA APP]

| Pantalla | Captura |
| --- | --- |
| Inicio de sesión | [CAPTURA: login] |
| Configuración del simulacro | [CAPTURA: configuración] |
| Examen en curso | [CAPTURA: examen] |
| Resultados por área y subárea | [CAPTURA: resultados] |
| Historial y métricas | [CAPTURA: historial] |
| Panel docente | [CAPTURA: panel docente] |
| Panel de administración | [CAPTURA: administración] |

Sugerencia: guarda las imágenes en `docs/capturas/` y enlázalas como `![Login](docs/capturas/login.png)`.

## Funciones

**Alumnos**
- Simulacro completo (270 min, cuotas oficiales por área y subárea, lecturas completas y seguidas) o práctica libre por módulos, con pausa.
- Autoguardado por lotes cada 25 s, al cambiar de área, al ocultar la pestaña y antes de enviar. Si el envío falla por la red, se reintenta solo cada 15 s y al recuperar la conexión.
- Resultados congelados al finalizar: editar después el banco no cambia la calificación. Desglose por área y subárea oficial, con explicaciones.
- "Repetir falladas", historial paginado (20 por página) y métricas acumuladas: promedio, mejor índice, último nivel de inglés y aciertos por área y subárea.
- Reporte de reactivos con errores.
- Grupos con código de invitación, prácticas asignadas y retroalimentación del docente (`/mi-clase`).

**Cuenta y privacidad**
- Registro con aceptación obligatoria del aviso de privacidad; el servidor guarda la fecha y la versión aceptada.
- Aviso público en `/privacidad`, marcado como **BORRADOR** mientras tenga espacios por llenar.
- Eliminación de la propia cuenta desde el perfil, con contraseña y doble confirmación. Borra intentos, membresías, notas y sesiones; los reportes conservan solo el motivo.
- Un administrador puede restablecer la contraseña de un usuario: se genera una temporal que caduca en 24 h, se cierran sus sesiones y se exige cambiarla.

**Docentes y administración**
- Panel docente: KPIs, áreas por reforzar, expediente por alumno, prácticas asignadas, notas y exportación a CSV y Excel del grupo o de un alumno. Los grupos archivados se pueden eliminar.
- Panel de administración: cobertura del banco, edición de reactivos y lecturas, importador JSON, reportes y gestión de usuarios y roles.

**Operación**
- Pensado para la cuota gratuita de Firestore (plan Spark); ver "Uso eficiente de la cuota gratuita" más abajo.
- Respaldo a JSON con `npm run db:backup`, sin sesiones ni contraseñas.
- Compresión HTTP, tiempo límite de 60 s por petición en el cliente y limpieza periódica de sesiones vencidas.

## Arquitectura

| Capa | Tecnología |
| --- | --- |
| Backend | Node.js + Express 5 + TypeScript + Cloud Firestore (`firebase-admin`) |
| Frontend | Vue 3 + Vite + TypeScript + Pinia + Vue Router + Tailwind CSS + KaTeX |
| Auth | `bcryptjs` + sesiones en Firestore + cookie `HttpOnly` (`SameSite=Lax`, `Secure` en producción). No usa Firebase Auth |
| Pruebas | Vitest + Supertest sobre un Firestore en memoria (no toca ningún proyecto real); Vitest + jsdom en el frontend; emulador de Firestore opcional |
| Calidad | ESLint + Prettier en backend y frontend; CI en GitHub Actions y Dependabot |
| Despliegue | Un solo Web Service en Render: Express sirve `/api` y el frontend compilado (`frontend/dist`) |

```
package.json             scripts de la raíz (install:all, build, start)
backend/
  src/
    config/env.ts        variables de entorno validadas con Zod
    db/                  firebase.ts, colecciones, catálogo, seed y Firestore en memoria (pruebas)
    db/questions/        banco de reactivos originales: un JSON por área o módulo
    middleware/          auth (requireAuth/requireRole + caché de sesiones), rate limit, errores
    routes/              auth, attempts, reports, catalog, health, teacher, student
    routes/admin/        panel de administración: preguntas y subidas, lecturas, reportes, usuarios
    services/            banco en memoria, armado de exámenes, calificación, métricas (userStats), usuarios,
                         grupos, borrado de cuentas, limpieza de sesiones, respaldo y escritura de reactivos
    services/teacherReports/  datos, formato, CSV y Excel de las exportaciones docentes
    scripts/             seedQuestions (banco completo), importQuestions (JSON suelto) y backupFirestore
    tests/               pruebas de API; tests/emulator/ corre contra el emulador de Firestore
  backups/               respaldos de npm run db:backup (ignorado por git)
  data/                  base SQLite antigua (solo respaldo local; ignorada por git, ya no se usa)
frontend/
  src/                   vistas, componentes, stores y servicios
  src/stores/exam/       persistencia, autoguardado y envío del examen (los usa stores/examStore.ts)
  src/tests/             pruebas de Vitest
firebase.json            reglas, índices y emulador de Firestore
```

## Modelo de datos en Firestore

| Colección | Documento | Contenido |
| --- | --- | --- |
| `users` | id numérico (aleatorio de 9 dígitos en cuentas nuevas) | Perfil, rol y hash de contraseña |
| `user_emails` | correo en minúsculas | `{ user_id }`: garantiza correos únicos (se crea en la misma transacción que el usuario) |
| `sessions` | SHA-256 del token | Usuario y expiración de la sesión |
| `counters` | `question_reports` (y `users`, solo de cuentas antiguas) | Contadores para ids numéricos |
| `areas` | slug | Área o módulo del catálogo con sus subáreas embebidas |
| `passages` | slug (estable) | Lecturas compartidas |
| `questions` | slug (estable) | Reactivo con sus 3 opciones embebidas (`is_correct`, `explanation`) |
| `attempts` | UUID | Intento con sus preguntas, orden de opciones y respuestas embebidas en `items` |
| `question_reports` | id numérico | Reportes de reactivos |
| `user_stats` | id del usuario | Métricas del historial; se actualizan al finalizar cada intento |

Los campos conservan los nombres en `snake_case` del esquema anterior, por lo que los contratos JSON del frontend no cambiaron.

### Uso eficiente de la cuota gratuita (plan Spark: 50 000 lecturas/día)

- El catálogo, las lecturas y los reactivos se leen una vez al iniciar y quedan en memoria. Armar simulacros, calificar, `/api/catalog` y la cobertura del panel no leen Firestore. Las altas, ediciones, archivados e importaciones de `/admin` actualizan esa caché directamente.
- Cada intento es un solo documento: abrir un examen cuesta 1 lectura y guardar una respuesta, 1 lectura + 1 escritura.
- Las sesiones se guardan en caché 60 s, en lugar de leer sesión y usuario en cada petición.
- Las métricas del historial salen de `user_stats/{userId}` (1 lectura). El documento se actualiza en la misma transacción que cierra el intento y se reconstruye una sola vez, leyendo todos los intentos, si no existe.
- Los intentos finalizados guardan un resumen. Los antiguos que no lo tienen se leen completos una vez y su resumen se guarda; después el panel docente solo lee los campos ligeros, sin `items`.
- Las sesiones vencidas se borran al arrancar y cada 6 horas, en lotes de 400.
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
| `FIRESTORE_EMULATOR_HOST` | Solo para `npm run test:emulator` (lo define el emulador); prohibida en producción |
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
npm run db:backup                        # exporta Firestore a backend/backups/ (ver Respaldo)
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

### Respaldo de Firestore

```bash
cd backend
npm run db:backup
```

Exporta cada colección a `backend/backups/<fecha>/<colección>.json`, más un `manifest.json` con los conteos. La carpeta está en `.gitignore`.

- **No incluye** la colección `sessions` ni el campo `password_hash` de los usuarios. Al restaurar, cada usuario necesitará una contraseña nueva (por ejemplo, con "Restablecer contraseña" desde `/admin`).
- **Cuota:** lee cada documento una vez. Con el banco completo y los intentos, un respaldo puede costar varios miles de lecturas de las 50 000 diarias del plan Spark.
- **Necesita** las credenciales de Firebase en `backend/.env`; sin ellas se detiene sin exportar nada.
- **No es una exportación oficial:** no es consistente en un instante (los documentos se leen por colección) y no hay script de restauración. Para respaldos programados y restaurables usa la exportación administrada de Firestore (plan Blaze).
- **Datos personales:** los archivos contienen nombres, correos e intentos. Guárdalos fuera de carpetas sincronizadas o compartidas.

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
cd backend && npm run lint && npm test && npm run build
cd ../frontend && npm run lint && npm test && npm run build
cd .. && npm run build
```

- **Backend (`npm test`):** usa `FIRESTORE_IN_MEMORY=true`, un Firestore en memoria que implementa el subconjunto del API usado por el backend (transacciones, lotes, consultas, `select()` y `count()`) y cuenta las lecturas. Nunca se conecta a un proyecto real.
- **Frontend (`npm test`):** Vitest con jsdom. Cubre `examStore` (autoguardado, reintentos, envío y `localStorage`), las guardas del router y la sanitización de `MathText`. No llama a la API.
- **Lint y formato:** `npm run lint` (ESLint) y `npm run format` / `npm run format:check` (Prettier) en cada carpeta. El código existente todavía no se ha reformateado con Prettier, así que `format:check` reporta diferencias; `any` aparece como aviso.
- **Emulador de Firestore (`npm run test:emulator` en `backend/`):** prueba transacciones y consultas contra el emulador oficial. Necesita Java 21 o superior y `firebase-tools` (`npm install -g firebase-tools`). Usa el proyecto `demo-exani`, que Firebase nunca conecta a un proyecto real, y las pruebas se niegan a correr sin el emulador. No forma parte de `npm test` ni del CI.
- **CI (`.github/workflows/ci.yml`):** lint, pruebas y compilación de backend y frontend en cada push y pull request. Dependabot (`.github/dependabot.yml`) propone cada semana actualizaciones de npm (backend y frontend) y de GitHub Actions.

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

## Panel docente

Los usuarios con rol `teacher` (o `admin`) entran a `/docente`:

- crean grupos con un código de invitación de 8 caracteres, sin `O/0/I/1/L` para que sea fácil de dictar;
- ven KPIs, áreas y subáreas por reforzar, el expediente de cada alumno y la revisión de sus intentos ya finalizados;
- asignan prácticas y dejan observaciones privadas o visibles;
- exportan el grupo o un alumno a CSV (UTF-8 con BOM) y a Excel, protegidos contra inyección de fórmulas. Todas las fechas de ambos formatos están en hora de Ciudad de México (`America/Mexico_City`), y una fecha límite `AAAA-MM-DD` vence a las 23:59:59 de ese día en esa zona;
- eliminan definitivamente un grupo archivado (membresías, prácticas, notas y código), sin tocar las cuentas ni los intentos de los alumnos.

Los alumnos usan `/mi-clase` para unirse con el código, iniciar las prácticas asignadas y leer la retroalimentación visible.

| Colección | Documento | Contenido |
| --- | --- | --- |
| `classrooms` | UUID | Grupo, `teacherId`, `joinCode`, `isActive`, `studentCount` denormalizado |
| `classroomCodes` | código | `{ classroomId }`: unicidad del código mediante transacción |
| `classroomMembers` | `${classroomId}_${studentId}` | Membresía idempotente (`active` / `removed`) |
| `assignments` | UUID | Práctica asignada (`config` compatible con `examBuilder`) |
| `teacherNotes` | UUID | Observación (`visibleToStudent`) |

**Índices de Firestore:** las consultas del panel filtran por un solo campo (igualdad o `in`) y ordenan en memoria. La única consulta con índice compuesto es la página del historial, `attempts(user_id, started_at desc)`, definida en `firestore.indexes.json`. Mientras ese índice no exista, el historial ordena en memoria y sigue funcionando. Para publicarlo:

```bash
npm install -g firebase-tools
firebase login
firebase deploy --only firestore:indexes --project <ID-de-tu-proyecto>
```

Usa `--only firestore:indexes`: un `firebase deploy` completo también publicaría las reglas de `firestore.rules`.

Cuidado de cuota:
- Cada intento finalizado guarda un `summary` (puntaje evaluable, inglés, aciertos por área y subárea, duración). Los intentos anteriores lo calculan una vez y lo guardan; el panel solo lee los campos ligeros, sin `items`.
- Los intentos por alumno se cachean 2 min y se invalidan al crear o terminar un intento.

| Método y ruta | Descripción |
| --- | --- |
| `GET/POST /api/teacher/classrooms`, `PATCH /api/teacher/classrooms/:id` | Grupos (`regenerateCode`, `isActive`) |
| `DELETE /api/teacher/classrooms/:id` | Eliminar un grupo archivado (su docente o un admin) |
| `DELETE /api/teacher/classrooms/:id/members/:studentId` | Retirar alumno (no borra cuenta ni intentos) |
| `GET /api/teacher/classrooms/:id/overview` | KPIs, áreas y subáreas por reforzar, resumen por alumno |
| `GET /api/teacher/classrooms/:id/students/:studentId` | Expediente del alumno |
| `GET /api/teacher/classrooms/:id/students/:studentId/attempts/:attemptId` | Revisión de un intento finalizado |
| `GET/POST /api/teacher/classrooms/:id/assignments`, `PATCH/DELETE …/assignments/:assignmentId` | Prácticas asignadas con cumplimiento |
| `POST /api/teacher/classrooms/:id/students/:studentId/notes`, `PATCH/DELETE /api/teacher/notes/:noteId` | Notas |
| `GET /api/teacher/classrooms/:id/export.csv`, `…/export.xlsx` | Exportación del grupo |
| `GET /api/teacher/classrooms/:id/students/:studentId/export.csv`, `…/export.xlsx` | Exportación de un alumno |
| `GET /api/student/classrooms`, `POST /api/student/classrooms/join`, `DELETE /api/student/classrooms/:classroomId/leave` | Grupos del alumno |
| `GET /api/student/assignments`, `GET /api/student/feedback` | Prácticas y retroalimentación visible |
| `GET /api/admin/users?q=&page=&pageSize=`, `PATCH /api/admin/users/:id/role` | Búsqueda de cuentas y asignación de roles |
| `POST /api/admin/users/:id/reset-password` | Contraseña temporal (solo admin con sesión, no `x-admin-key`) |
| `DELETE /api/auth/account` | Eliminar la propia cuenta (pide la contraseña) |

Opcional: `SEED_TEACHER_EMAIL` y `SEED_TEACHER_PASSWORD` crean un docente con `npm run db:seed`.

## Roles

| Rol | Permisos |
| --- | --- |
| `student` | Presentar simulacros, ver su historial y perfil, reportar reactivos |
| `teacher` | Lo de `student` + panel `/docente` (grupos, seguimiento, prácticas asignadas, notas y CSV) |
| `editor` | Lo de `student` + panel `/admin` (cobertura, reactivos, lecturas, importador, reportes) |
| `admin` | Todo lo anterior + gestión de usuarios y roles, restablecimiento de contraseñas, supervisión de todos los grupos y recarga de la caché del banco |

## Reglas del simulador

- Áreas transversales siempre incluidas (Comprensión lectora, Redacción indirecta, Pensamiento matemático).
- **Premedicina** se presenta sola (48 reactivos); **Ciencias experimentales + Ciencias sociales**, solo juntas; el resto, exactamente 2 módulos específicos.
- Sin penalización por respuestas incorrectas. Inglés es diagnóstico (*Satisfactorio* con 60 % o más).
- La API nunca expone `correctOption`, `isCorrect` ni `explanation` mientras el intento esté abierto.
- La expiración del tiempo se valida en el servidor; guardar respuestas en un intento cerrado devuelve `409`.
- **Reloj:** cada respuesta de intento incluye `serverNow`; el cliente guarda la diferencia con el reloj del dispositivo y mide el tiempo restante con la hora del servidor, así que un equipo con la hora mal puesta no gana ni pierde minutos.
- **Pausa (solo práctica):** el reloj se congela mientras está en pausa y el tiempo en pausa no cuenta como transcurrido, ni siquiera al recargar la página. El servidor no conoce las pausas: la duración que guarda va del inicio al envío.
- **Acceso simulado:** con esa opción, el intento (y sus 270 minutos) se crea al cerrar las instrucciones, no al salir de la configuración.
- **Vencimiento:** un intento abierto cuyo tiempo y margen de gracia (10 min) ya pasaron se cierra como `expired` al abrirlo, al listar el historial o al cargar los paneles del docente y del alumno (máximo 20 por petición).
- **Sesión caducada:** si la sesión caduca a mitad del examen, el intento y las respuestas pendientes se guardan en el dispositivo para esa misma cuenta; al volver a entrar se restauran y se envían. Otra cuenta en el mismo equipo no los ve. Cerrar sesión o borrar la cuenta sí borra todo.
- Antes de reemplazar un examen en curso o en pausa (nuevo simulacro, práctica asignada o repaso de falladas) se pide confirmación; consultar un resultado antiguo nunca reemplaza el examen en curso.

## Scripts

| Carpeta | Script | Qué hace |
| --- | --- | --- |
| raíz | `npm run install:all` | Instala backend y frontend (`npm ci`) |
| raíz | `npm run build` / `npm start` | Compila frontend y backend / arranca el servidor compilado |
| raíz | `npm test` | Pruebas del backend |
| `backend/` | `npm run dev` | API en modo desarrollo (`tsx watch`) |
| `backend/` | `npm test` / `npm run test:emulator` | Pruebas con Firestore en memoria / contra el emulador |
| `backend/` | `npm run lint` / `npm run format` | ESLint / Prettier |
| `backend/` | `npm run db:seed` | Catálogo y cuentas semilla |
| `backend/` | `npm run seed:questions` (`-- --dry-run`) | Valida y sube el banco de reactivos |
| `backend/` | `npm run import:questions` | Importa un JSON suelto de reactivos |
| `backend/` | `npm run db:backup` | Respaldo de Firestore a `backend/backups/` |
| `frontend/` | `npm run dev` / `npm run build` | Vite en desarrollo / compilación con `vue-tsc` |
| `frontend/` | `npm test` | Pruebas de Vitest |
| `frontend/` | `npm run lint` / `npm run format` | ESLint / Prettier |

## Licencia

Pendiente de definir. Mientras no haya un archivo `LICENSE`, el código no tiene una licencia de uso abierta.
