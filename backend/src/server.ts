import { createApp } from './app.js'
import { env } from './config/env.js'
import { initDb } from './db/index.js'
import { runSeed } from './db/seed.js'

initDb()
runSeed()

const app = createApp()
app.listen(env.PORT, () => {
  console.log(`API EXANI-II escuchando en http://localhost:${env.PORT}`)
})
