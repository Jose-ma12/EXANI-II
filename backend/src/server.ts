import { createApp } from './app.js'
import { env } from './config/env.js'
import { closeDb, initDb } from './db/index.js'
import { runSeed } from './db/seed.js'
import { logStorageMode } from './services/imageStorage.js'

async function main() {
  await initDb()
  await runSeed()
  logStorageMode()

  const app = createApp()
  const port = Number(process.env.PORT) || env.PORT || 3000
  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`API EXANI-II escuchando en http://0.0.0.0:${port} (${env.NODE_ENV})`)
  })

  // Render/Railway send SIGTERM on deploys: finish in-flight requests, then close the pool
  const shutdown = (signal: string) => {
    console.log(`${signal} recibido, cerrando servidor...`)
    server.close(() => {
      closeDb().finally(() => process.exit(0))
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

main().catch((err) => {
  console.error('No se pudo iniciar el servidor:', err)
  process.exit(1)
})
