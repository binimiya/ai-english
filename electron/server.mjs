import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
}

function sendJson(res, status, data) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

export function startLocalServer(webRoot, proxy, preferredPort = 51730) {
  const rootDir = path.resolve(webRoot)
  const apiHandlers = []
  proxy.configureServer({
    middlewares: {
      use(fn) {
        apiHandlers.push(fn)
      },
    },
  })

  function handleApi(req, res) {
    const mw = apiHandlers[0]
    if (!mw) return sendJson(res, 500, { error: 'proxy missing' })
    mw(req, res, () => sendJson(res, 404, { error: '接口不存在' }))
  }

  function serveFile(req, res, filePath) {
    const ext = path.extname(filePath).toLowerCase()
    res.statusCode = 200
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
    res.setHeader(
      'Cache-Control',
      filePath.includes(`${path.sep}assets${path.sep}`)
        ? 'public, max-age=31536000, immutable'
        : 'no-cache',
    )
    if (req.method === 'HEAD') return res.end()
    const stream = fs.createReadStream(filePath)
    stream.on('error', () => {
      if (!res.headersSent) res.statusCode = 500
      res.end()
    })
    stream.pipe(res)
  }

  async function serveStatic(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      return res.end('Method not allowed')
    }
    let rel
    try {
      rel = decodeURIComponent(pathname)
    } catch {
      res.statusCode = 400
      return res.end('Bad request')
    }
    if (rel === '/' || rel === '') rel = '/index.html'
    const filePath = path.resolve(path.join(rootDir, rel))
    if (filePath !== rootDir && !filePath.startsWith(rootDir + path.sep)) {
      res.statusCode = 403
      return res.end('Forbidden')
    }
    try {
      const stat = await fsp.stat(filePath)
      if (stat.isDirectory()) {
        return serveFile(req, res, path.join(filePath, 'index.html'))
      }
      return serveFile(req, res, filePath)
    } catch {
      if (!path.extname(pathname)) {
        return serveFile(req, res, path.join(rootDir, 'index.html'))
      }
      res.statusCode = 404
      return res.end('Not found')
    }
  }

  const server = http.createServer((req, res) => {
    let pathname = '/'
    try {
      pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname
    } catch {
      res.statusCode = 400
      return res.end('Bad request')
    }
    if (pathname.startsWith('/api/')) {
      handleApi(req, res)
      return
    }
    serveStatic(req, res, pathname).catch((err) => {
      if (!res.headersSent) res.statusCode = 500
      res.end(String(err && err.message ? err.message : err))
    })
  })

  return new Promise((resolve, reject) => {
    function listen(port, retry) {
      const onError = (err) => {
        server.removeListener('listening', onListening)
        if (!retry && err && err.code === 'EADDRINUSE') {
          listen(0, true)
          return
        }
        reject(err)
      }
      const onListening = () => {
        server.removeListener('error', onError)
        const addr = server.address()
        resolve({
          server,
          origin: `http://127.0.0.1:${addr.port}`,
          url: `http://127.0.0.1:${addr.port}/`,
        })
      }
      server.once('error', onError)
      server.once('listening', onListening)
      server.listen(port, '127.0.0.1')
    }
    listen(preferredPort, false)
  })
}
