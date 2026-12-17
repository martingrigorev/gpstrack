import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import express from 'express';
import { flushBufferToDisk } from './server/buffer.ts';
import { getDb, initDatabase, runRetentionCleanup } from './server/db.ts';
import { registerRoutes } from './server/routes.ts';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

function isCompressibleContentType(contentType: unknown): boolean {
  if (typeof contentType !== 'string') return false;
  const mime = contentType.split(';')[0].trim().toLowerCase();
  return (
    mime === 'application/json' ||
    mime === 'application/javascript' ||
    mime === 'text/javascript' ||
    mime === 'text/css' ||
    mime === 'text/html' ||
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime === 'image/svg+xml' ||
    mime === 'application/gpx+xml' ||
    mime === 'application/vnd.google-earth.kml+xml'
  );
}

function gzipCompressionMiddleware(): express.RequestHandler {
  return (req, res, next) => {
    if (req.method === 'HEAD' || req.path === '/api/events' || req.path.startsWith('/downloads/')) {
      next();
      return;
    }

    const acceptEncoding = String(req.headers['accept-encoding'] || '').toLowerCase();
    if (!acceptEncoding.includes('gzip')) {
      next();
      return;
    }

    const origSend = res.send.bind(res);
    res.send = ((body?: unknown): express.Response => {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origSend(body);
      }
      if (body === undefined || body === null) {
        return origSend(body);
      }

      let buf: Buffer;
      if (Buffer.isBuffer(body)) {
        buf = body;
      } else if (typeof body === 'string') {
        buf = Buffer.from(body, 'utf8');
      } else {
        // Express converts objects via res.json -> res.send(jsonString), handle defensive fallback
        const json = JSON.stringify(body);
        if (!res.getHeader('Content-Type')) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
        }
        buf = Buffer.from(json, 'utf8');
      }

      const contentType = res.getHeader('Content-Type');
      if (buf.length < 1024 || !isCompressibleContentType(contentType)) {
        return origSend(body);
      }

      try {
        const compressed = zlib.gzipSync(buf, { level: 6 });
        if (compressed.length >= buf.length) {
          return origSend(body);
        }
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', String(compressed.length));
        return origSend(compressed);
      } catch {
        return origSend(body);
      }
    }) as express.Response['send'];

    next();
  };
}

async function startServer() {
  initDatabase();
  runRetentionCleanup();

  const cleanupTimer = setInterval(() => {
    try {
      flushBufferToDisk('pre_cleanup');
      runRetentionCleanup();
    } catch (err) {
      console.error('Scheduled retention cleanup failed:', err);
    }
  }, 6 * 60 * 60 * 1000);
  cleanupTimer.unref();

  const app = express();
  app.set('trust proxy', true);
  app.use(gzipCompressionMiddleware());
  app.use(express.json({ limit: '2mb' }));

  // Serve compiled Android APK directly inside the app files
  const sendApkFile = () => (req: express.Request, res: express.Response) => {
    const primaryPath = path.resolve(process.cwd(), 'public', 'downloads', 'gpstrack.apk');
    const legacyPath = path.resolve(process.cwd(), 'public', 'downloads', 'lightweight-gps-tracker.apk');
    const apkPath = fs.existsSync(primaryPath) ? primaryPath : legacyPath;
    if (!fs.existsSync(apkPath)) {
      res.status(404).json({ error: 'APK is not built yet' });
      return;
    }
    const stat = fs.statSync(apkPath);
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="gpstrack.apk"');
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Cache-Control', 'no-cache');
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    fs.createReadStream(apkPath).pipe(res);
  };

  app.get('/downloads/gpstrack.apk', sendApkFile());
  app.head('/downloads/gpstrack.apk', sendApkFile());
  app.get('/downloads/lightweight-gps-tracker.apk', sendApkFile());
  app.head('/downloads/lightweight-gps-tracker.apk', sendApkFile());

  registerRoutes(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.all('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API route not found' });
    });
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        maxAge: '365d',
        immutable: true,
      }),
    );
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`gpstrack server listening on http://0.0.0.0:${PORT}`);
  });
  httpServer.requestTimeout = 0;

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, flushing RAM buffer to SQLite...`);
    try {
      const result = flushBufferToDisk(`shutdown:${signal}`, getDb(), true);
      console.log(
        `Flushed ${result.flushed_locations} buffered points (${result.flushed_devices} devices) before exit.`,
      );
    } catch (err) {
      console.error('Failed to flush buffer on shutdown:', err);
    }
    try {
      getDb().close();
    } catch {
      // ignore close error
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
