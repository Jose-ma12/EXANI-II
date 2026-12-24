# Progreso del trabajo (prompt maestro EXANI-II)

Se actualiza en cada commit. Si la sesión se corta, comparar con `git log --oneline` y seguir desde el primer punto sin marcar.

## Parte A — Corrección de errores (rama `fix/auditoria-2`)

| Punto | Estado | Commit |
| --- | --- | --- |
| Paso 0 (README a LF, rama, línea base 107/25 pruebas, 24/109 advertencias) | hecho | 3f929ef |
| A1 huecos `________` | hecho | e2086a3 |
| A2 reloj de práctica y pausa | hecho | 66ffaa7 |
| A3 atajos con Ctrl/Cmd/Alt | hecho | 1d09977 |
| A4 intento al cerrar instrucciones | hecho | 83932db |
| A5 sesión caducada | hecho | 1f0b431 |
| A6 reloj del servidor | hecho | c00cf71 |
| B1 lectura e imagen en revisiones | hecho | 39df260 |
| B2 numeración al filtrar | hecho | 4e91975 |
| B3 repetir falladas | hecho | 417d037 |
| B4 revisión separada del intento en curso | hecho | 954441c |
| B5 confirmar reemplazo | hecho | c99f016 |
| B6 folio | hecho | 1b6f8a5 |
| B7 vencidos al listar | hecho | 062ae5e |
| B8 calculadora | hecho | aa80e9b |
| B9 módulos preferidos | hecho | 1774bec |
| C1–C6 reportes docentes | hecho | 9b8e810 |
| C7 textos del resumen | hecho | 0d60d9a |
| D1, D3, D4 robustez backend | hecho | f315e93 |
| D2 paginación de usuarios | hecho | 81b249a |
| E1 imagen sin uso | hecho | 59e7755 |
| E2 README | hecho | 8f24877 |
| E3 aviso de privacidad | pendiente del usuario (datos reales) | — |
| E4 base SQLite antigua | pendiente del usuario (no se borra) | — |
| E5 npm audit | hecho (overrides) | 406dd1e |
| Lint sin advertencias nuevas | hecho | 9cd957a |
| Error extra: fmtDate con timeStyle (rompía la revisión docente) | hecho | 4c61b64 |
| Verificación en navegador (Chrome sin interfaz, API en memoria en :3100, Vite en :5180) | hecho: 26 flujos OK | — |

## Parte B — Contenido y distribución (rama `feature/contenido-y-distribucion`)

| Fase | Estado | Commit |
| --- | --- | --- |
| 1 Práctica por área | hecha | 4c9bd76 |
| 2 Subáreas, cantidad y no vistas primero | hecha | d16fb15 |
| 3 Inicio | hecha | d9bb7ce, d687d6e |
| 4 Examen, resultados e historial | hecha | 0c78fa0, aa79fbb |
| 5 Preguntas mal ubicadas | hecha | b5f2005 |
| 6 Retirar y reemplazar | hecha (redacción en la 7) | 8e0c044 |
| 7 Redacción indirecta y lectora | hecha | 665283b |
| 8 Temas faltantes | hecha (264 preguntas nuevas en total en las fases 5–8) | 4f6ebaa, 3623ca7, b8b0b8c, 4ae01eb, fe1b059, d844d8f, e9b7ff0 |
| 9 Adivinar por longitud | hecha (máximo 39.4 % por área, total 28.4 %) | ee6d03a |
| 10.1 Explicaciones y prueba del banco | hecha | 6f0a45a |
| Verificación final (pruebas, lint, build, dry-run, recorrido en escritorio y móvil, REVISION-CONTENIDO.md) | hecha | este commit |
| 10.2 Ampliación del banco | en curso en `feature/banco-ampliado` (ver abajo) | — |

## Parte C — Subida a GitHub

| Paso | Estado |
| --- | --- |
| Ramas: todas las locales ya estaban dentro de la rama; `origin/main` sin commits nuevos | hecho |
| Revisión de seguridad de `origin/main..HEAD` | limpia |
| Verificación (lint, test, build, dry-run) | verde; `npm ci` local bloqueado por el servidor de desarrollo del usuario, se usó `npm install` y el CI hizo `npm ci` limpio |
| Push y PR #6 | hecho |
| CI del PR | verde (tras corregir una prueba que dependía de la zona horaria, b088229) |
| Merge con `[skip render]` | hecho, 8822fb2 |
| CI en `main` | verde |

## Fase 10.2 — Ampliación del banco (rama `feature/banco-ampliado`, PR sin merge)

Meta: activas ≥ 3 × cupo de cada subárea (1 728). Lotes de 30 como máximo.

| Lote | Contenido | Commit |
| --- | --- | --- |
| 1 | Comprensión lectora: 6 lecturas de estudio y 4 literarias (cl-p18 a cl-p27, cl-058 a cl-087) | abc3ca4 |
| 2 | Lectora: participación social (cl-p28, cl-088 a cl-090). Redacción indirecta: 5 textos de estudio y 4 de participación social (ri-p11 a ri-p19, ri-061 a ri-087) | fcc26e8 |
| 3 | Redacción indirecta: 5 textos de estudio y 5 de participación social (ri-p20 a ri-p29, ri-088 a ri-117) | bbd3f51 |
| 4 | Redacción: acta (ri-p30, ri-118 a ri-120). Pensamiento matemático: 21 de comprensión matemática y 6 de matematización (pm-057 a pm-083) | 81ac723 |
| 5 | Matematización (pm-084 a pm-090) e inglés, redacción indirecta (in-043 a in-060) | este commit |

