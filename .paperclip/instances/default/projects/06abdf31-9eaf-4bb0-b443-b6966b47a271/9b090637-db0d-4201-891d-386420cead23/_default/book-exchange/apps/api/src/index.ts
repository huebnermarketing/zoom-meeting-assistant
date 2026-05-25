import http from 'http'
import { createApp } from './app.js'
import { createSocketServer } from './socket/index.js'
import { env } from './env.js'
import { logger } from './logger.js'

const app = createApp()
const httpServer = http.createServer(app)
const io = createSocketServer(httpServer)
app.set('io', io)

httpServer.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'api listening')
})
