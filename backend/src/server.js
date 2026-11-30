import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createApp } from './app.js'

const distDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist')
const staticDir = fs.existsSync(path.join(distDir, 'index.html')) ? distDir : null
const { server } = createApp({ staticDir })
const port = Number(process.env.PORT || 3001)

server.on('error', (error) => {
  console.error(`Não foi possível iniciar a API: ${error.message}`)
  process.exitCode = 1
})

server.listen(port, '127.0.0.1', () => {
  console.log(`API disponível em http://127.0.0.1:${port}`)
})
