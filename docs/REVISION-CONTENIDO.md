# Revisión de contenido y distribución (Parte B)

Rama `feature/contenido-y-distribucion`. Este documento resume los cambios de cada fase y deja las listas de
preguntas nuevas, movidas y retiradas para que **un docente las revise antes de cargarlas en Firestore**.

> Las preguntas viven en `backend/src/db/questions/*.json`. Ninguna se borró ni se reutilizó su slug: las
> retiradas pasaron a `"status": "draft"` y cada reemplazo es una pregunta nueva con slug nuevo. Los intentos
> antiguos que incluyen preguntas retiradas se siguen abriendo y calificando (lo comprueba
> `backend/src/tests/bankContent.test.ts`).

## Estado del banco

| | Antes | Después |
| --- | --- | --- |
| Reactivos | 576 | 840 |
| Activos | 576 | 786 |
| En draft (retirados) | 0 | 54 |
| Lecturas | 12 | 35 |
| Áreas y módulos con cupo cubierto | 22/22 | 22/22, también por subárea |
| Correcta = opción más larga (activas) | 47.1 % | 28.4 % (máximo por área: 39.4 %) |

Validación: `cd backend && FIRESTORE_IN_MEMORY=true npm run seed:questions -- --dry-run` → 0 errores, 22 áreas
OK y sin advertencias de longitud.

## Cambios por fase

### Fase 1 — Práctica por área (4c9bd76)
La práctica acepta las áreas transversales (Comprensión lectora, Redacción indirecta, Pensamiento matemático)
e Inglés por separado, y cualquier combinación de módulos sin la regla de parejas del simulacro. El simulacro
mantiene sus reglas (`validateModuleSelection(ids, catalog, mode)`).

### Fase 2 — Subáreas, cantidad y preguntas no vistas (d16fb15)
En práctica se pueden elegir subáreas concretas y la cantidad (10, 20 o todas). Las preguntas se mezclan y se
priorizan las que el estudiante no vio en sus últimos 10 intentos. El simulacro y las asignaciones rechazan
estos parámetros (400).

### Fase 3 — Inicio (d9bb7ce, d687d6e)
Dos entradas claras («Simulacro» y «Practicar»), módulos agrupados y plegables, aviso cuando una selección
reemplaza a otra y barra fija para iniciar en móvil.

### Fase 4 — Examen, resultados e historial (0c78fa0, aa79fbb)
- Examen: pestañas por área con contestadas/total y numeración global; en móvil, barra compacta con el resto de
  acciones en un menú (el enunciado empieza a 292 px en 390×844).
- Resultados: revisión plegada por área; la práctica no muestra índice estimado.
- Historial: columna de áreas, gráfica de avance, recomendación y opción para descartar un intento.
- Backend: `DELETE /api/attempts/:id`; las estadísticas del índice solo cuentan simulacros (`STATS_VERSION=2`).

### Fase 5 — Preguntas mal ubicadas (b5f2005)
12 preguntas cambiaron de subárea (lista abajo) y se agregaron pr-049, pr-050, ps-025 y ps-026 para que ninguna
subárea quedara por debajo de su cupo.

### Fase 6 — Retirar y reemplazar (8e0c044)
Se retiraron preguntas con datos que caducan, enunciados ambiguos o temas fuera del temario (matemáticas
financieras, historia, física y derecho) y se reemplazaron por preguntas nuevas.

### Fase 7 — Redacción indirecta y comprensión lectora (665283b)
Las 30 preguntas de Redacción indirecta se retiraron y se reescribieron sobre 10 textos nuevos (ri-p01 a ri-p10,
ri-031 a ri-060). Comprensión lectora suma 9 lecturas (cl-p09 a cl-p17) y 27 preguntas.

### Fase 8 — Temas faltantes (4f6ebaa, 3623ca7, b8b0b8c, 4ae01eb, fe1b059, d844d8f, e9b7ff0)
Seis lotes de preguntas para cubrir los temas del temario que no tenían preguntas, en todas las áreas y
módulos. Las noticias y casos usan lugares y personas ficticios.

### Fase 9 — Adivinar por longitud (ee6d03a)
Se alargaron o precisaron distractores en 50 preguntas (sin volverlos correctos ni tocar el enunciado ni la
clave) para que ninguna área supere el 40 % de «correcta = opción más larga». El informe de `seed:questions`
cuenta ahora solo las activas. Preguntas modificadas: ad-007, ad-009, ad-012, ad-016, ad-017, ad-019, ad-020,
ad-021, sa-013, sa-016, sa-021, sa-022, sa-024, de-007, de-011, de-018, de-022, hi-004, hi-007, hi-010, hi-013,
hi-022, hi-024, li-003, li-006, li-007, li-009, li-016, li-020, bi-004, bi-006, bi-007, bi-008, bi-016, bi-023,
cs-002, cs-003, cs-004, cs-011, cs-017, cs-021, fi-004, fi-005, fi-007, fi-008, fi-011, fi-014, fi-017, cl-006 y
cl-018.

Se dejaron como más largas a propósito las 4 preguntas de Redacción que piden la forma gramatical correcta, porque
alargar los distractores cambiaría el punto que evalúan.

### Fase 10.1 — Explicaciones (6f0a45a)
- Revisión automática de las 2 358 explicaciones de las 786 activas: todas concuerdan con la clave (la correcta
  empieza con «Correcta» y los distractores con «Incorrecta») y ninguna cita letras de opción, que se barajan.
  La prueba `bankContent.test.ts` lo vigila en adelante.
- Revisión manual de una muestra de 29 preguntas con cálculos (cálculo, física, química, estadística,
  aritmética, matemáticas financieras y pensamiento matemático): sin errores de clave ni de cálculo.
- Lista de cambios: se hicieron concretas dos explicaciones vagas.
  - ar-018 (175 pesos): «No corresponde a la proporción…» → explica que equivale a multiplicar por 1.25 en lugar
    de 1.6.
  - pm-013 (6 días): «No se sigue de ninguna relación…» → explica que toma el número de pintores como días.

## Preguntas para revisión del docente

### Nuevas (264)

| Archivo | Slugs |
| --- | --- |
| administracion.json | ad-025, ad-026 |
| aritmetica.json | ar-025 a ar-028 |
| biologia.json | bi-025 a bi-036 |
| ciencias-experimentales.json | ce-025 a ce-040 |
| ciencias-salud.json | sa-025 a sa-028 |
| ciencias-sociales.json | cs-025 a cs-042 |
| comprension-lectora.json | cl-031 a cl-057 (lecturas cl-p09 a cl-p17) |
| derecho.json | de-025 a de-027 |
| economia.json | ec-025 a ec-030 |
| filosofia.json | fi-025 a fi-038 |
| fisica.json | fs-025 a fs-037 |
| historia.json | hi-025 a hi-030 |
| ingles-diagnostico.json | in-031 a in-042 (lecturas in-p05 a in-p08) |
| mate-financieras.json | mf-025 a mf-043 |
| pensamiento-matematico.json | pm-031 a pm-056 |
| premedicina.json | pr-049 a pr-066 |
| prob-estadistica.json | pe-025 a pe-032 |
| psicologia.json | ps-025 a ps-034 |
| quimica.json | qu-025 a qu-040 |
| redaccion-indirecta.json | ri-031 a ri-060 (textos ri-p01 a ri-p10) |

### Movidas de subárea (12)

| Slug | Antes | Ahora |
| --- | --- | --- |
| mf-006, mf-007, mf-012 | elementos-financieros-basicos | interes-simple |
| pm-014, pm-015 | comprension-matematica | matematizacion |
| pm-019, pm-020, pm-026, pm-027, pm-029 | matematizacion | comprension-matematica |
| pr-038 | biologia-celular-microbiologia | bioquimica-biologia-molecular |
| ps-007 | bases-biopsicosociales | aportaciones-psicologia |

### Retiradas a draft (54)

| Archivo | Slugs |
| --- | --- |
| derecho.json | de-021, de-023, de-024 |
| fisica.json | fs-013 a fs-017 |
| historia.json | hi-015 a hi-020 |
| mate-financieras.json | mf-002 a mf-005, mf-008 a mf-011, mf-013, mf-014 |
| redaccion-indirecta.json | ri-001 a ri-030 |

## Verificación

- Prueba del banco (`backend/src/tests/bankContent.test.ts`): retiradas en draft, movidas en su subárea, activas ≥
  cupo en cada subárea, lecturas que suman el cupo exacto en 20 simulacros por área, explicaciones coherentes e
  intento antiguo con preguntas retiradas que se abre y se califica.
- Backend: 155 pruebas, lint sin errores (24 advertencias, las mismas de la línea base), `tsc` sin errores.
- Frontend: 135 pruebas, lint sin errores (109 advertencias, las mismas de la línea base), build correcto.
- Recorrido local con Chrome sin interfaz contra la API con Firestore en memoria: registro, práctica de cada
  área transversal (Inglés incluido), simulacro completo de 138 reactivos, resultados e historial, en 1366×800 y
  390×844: 18 de 18 comprobaciones correctas y sin errores en la consola. En Redacción indirecta, «10» da 9
  reactivos porque los textos entran completos (la interfaz dice «Hasta 10»).
- El recorrido encontró un error de distribución, ya corregido: en 390×844 el examen medía hasta 436 px de
  ancho cuando el título de la lectura o la materia eran largos, porque la rejilla de los paneles no fijaba sus
  columnas en móvil. Ahora usa `grid-cols-1` y no hay desplazamiento horizontal.

## Capturas

Tomadas con cuentas de prueba del Firestore en memoria (sin datos reales), en `docs/capturas/`:

| Pantalla | Escritorio (1366×800) | Móvil (390×844) |
| --- | --- | --- |
| Inicio | ![](capturas/inicio-1366x800.png) | ![](capturas/inicio-390x844.png) |
| Examen | ![](capturas/examen-1366x800.png) | ![](capturas/examen-390x844.png) |
| Resultados | ![](capturas/resultados-1366x800.png) | ![](capturas/resultados-390x844.png) |
| Historial | ![](capturas/historial-1366x800.png) | ![](capturas/historial-390x844.png) |

## Pendiente

- **Revisión de un docente** de las 264 preguntas nuevas, las 12 movidas y las 50 de la Fase 9 antes de cargarlas.
- **Carga en Firestore**: el merge no actualiza el banco en producción. Primero `npm run db:backup` y después
  `npm run seed:questions` (en `backend/`), y luego recargar la caché o reiniciar el servicio.
- **No se comparó con la guía vigente del Ceneval**: los temas se tomaron del catálogo del proyecto
  (`backend/src/db/catalog.ts`).
- **Fase 10.2** (ampliar el banco a unas 1 700 activas): en la rama `feature/banco-ampliado`, con su propio PR.
- Observación: al iniciar sesión, la notificación tapa unos segundos la barra móvil de Inicio.

## Fase 10.2 — Ampliación del banco (rama `feature/banco-ampliado`, sin merge)

Meta: activas ≥ 3 × el cupo de cada subárea (1728 en total). Se empezó por lectora, redacción y matemáticas,
como pide el plan, en lotes de 30 como máximo con validación y commit por lote. Avance: **145 preguntas nuevas y
31 lecturas o textos**; el banco pasa de 786 a 931 activas. Faltan **797**.

| Lote | Preguntas nuevas | Lecturas o textos |
| --- | --- | --- |
| 1 | cl-058 a cl-087 | cl-p18 a cl-p27 |
| 2 | cl-088 a cl-090, ri-061 a ri-087 | cl-p28, ri-p11 a ri-p19 |
| 3 | ri-088 a ri-117 | ri-p20 a ri-p29 |
| 4 | ri-118 a ri-120, pm-057 a pm-083 | ri-p30 |
| 5 | pm-084 a pm-090, in-043 a in-060 | — |

Cumplen la meta: lectora/ambito-estudio, lectora/ambito-literario, lectora/ambito-participacion-social, redaccion/estudio, redaccion/participacion-social, matematica/comprension-matematica, matematica/matematizacion, ingles/redaccion-indirecta.

En todos los lotes: cálculos y distractores verificados ejecutándolos, fórmulas renderizadas con KaTeX sin errores,
explicaciones que concuerdan con la clave y no citan letras, correcta más larga en 19 de 145 y posiciones de la
correcta repartidas. Datos de encuestas, lugares y personas, ficticios.

### Lo que falta por subárea

| Subárea | Cupo | Activas | Meta (3×) | Faltan |
| --- | --- | --- | --- | --- |
| ingles/comprension-lectora | 15 | 15 | 45 | 30 |
| administracion/fundamentos | 10 | 12 | 30 | 18 |
| administracion/proceso-administrativo | 14 | 14 | 42 | 28 |
| aritmetica/principios-numeros-reales | 14 | 16 | 42 | 26 |
| aritmetica/problemas-numeros-racionales | 10 | 12 | 30 | 18 |
| biologia/la-celula | 12 | 18 | 36 | 18 |
| biologia/biodiversidad | 12 | 18 | 36 | 18 |
| calculo/calculo-diferencial | 12 | 12 | 36 | 24 |
| calculo/calculo-integral | 12 | 12 | 36 | 24 |
| salud/proceso-salud-enfermedad | 11 | 13 | 33 | 20 |
| salud/morfofisiologia | 13 | 15 | 39 | 24 |
| derecho/nociones-derecho | 10 | 10 | 30 | 20 |
| derecho/ramas-derecho | 14 | 14 | 42 | 28 |
| economia/principios-economia | 10 | 12 | 30 | 18 |
| economia/micro-macro | 14 | 18 | 42 | 24 |
| filosofia/fundamentos | 10 | 18 | 30 | 12 |
| filosofia/quehacer-filosofico | 14 | 20 | 42 | 22 |
| fisica/mecanica | 10 | 18 | 30 | 12 |
| fisica/optica-ondas-electromagnetismo | 14 | 14 | 42 | 28 |
| historia/historia-mexico | 14 | 14 | 42 | 28 |
| historia/historia-universal | 10 | 10 | 30 | 20 |
| literatura/ubicacion-espacio-temporal | 10 | 10 | 30 | 20 |
| literatura/generos-literarios | 14 | 14 | 42 | 28 |
| mate-financieras/elementos-financieros-basicos | 14 | 16 | 42 | 26 |
| mate-financieras/interes-simple | 10 | 17 | 30 | 13 |
| premedicina/salud-publica | 10 | 14 | 30 | 16 |
| premedicina/anatomia-fisiologia | 18 | 26 | 54 | 28 |
| premedicina/biologia-celular-microbiologia | 10 | 11 | 30 | 19 |
| premedicina/bioquimica-biologia-molecular | 10 | 15 | 30 | 15 |
| prob-estadistica/estadistica | 12 | 18 | 36 | 18 |
| prob-estadistica/probabilidad | 12 | 14 | 36 | 22 |
| psicologia/bases-biopsicosociales | 14 | 19 | 42 | 23 |
| psicologia/aportaciones-psicologia | 10 | 15 | 30 | 15 |
| quimica/fundamentos-generales | 14 | 18 | 42 | 24 |
| quimica/quimica-organica | 10 | 22 | 30 | 8 |
| ciencias-experimentales/quimica | 8 | 12 | 24 | 12 |
| ciencias-experimentales/fisica | 8 | 14 | 24 | 10 |
| ciencias-experimentales/biologia | 8 | 14 | 24 | 10 |
| ciencias-sociales/construccion-conocimiento | 12 | 24 | 36 | 12 |
| ciencias-sociales/fenomenos-sociales | 12 | 18 | 36 | 18 |
