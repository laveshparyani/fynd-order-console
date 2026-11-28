import express, { type ErrorRequestHandler, type Request } from 'express';
import type { DB } from './db.js';
import { AppError, notFound } from './errors.js';
import { getOrder, listOrders, placeOrder, transitionOrder } from './orders/service.js';
import { listProducts } from './products/service.js';

const param = (req: Request, name: string): string => String(req.params[name] ?? '');

export function createApp(db: DB) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/api/products', (_req, res) => {
    res.json({ products: listProducts(db) });
  });

  app.get('/api/orders', (req, res) => {
    res.json({ orders: listOrders(db, req.query) });
  });

  app.get('/api/orders/:reference', (req, res) => {
    res.json({ order: getOrder(db, param(req, 'reference')) });
  });

  app.post('/api/orders', (req, res) => {
    res.status(201).json({ order: placeOrder(db, req.body) });
  });

  app.post('/api/orders/:reference/transitions', (req, res) => {
    res.json({ order: transitionOrder(db, param(req, 'reference'), req.body) });
  });

  app.use('/api', (req, _res, next) => {
    next(notFound('ROUTE_NOT_FOUND', `No route for ${req.method} ${req.originalUrl}.`));
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof AppError) {
      res.status(err.status).json({
        error: { code: err.code, message: err.message, ...(err.details !== undefined && { details: err.details }) },
      });
      return;
    }
    // body-parser errors (malformed JSON, payload too large, ...)
    if (err && typeof err === 'object' && 'type' in err && typeof err.status === 'number' && err.status < 500) {
      const code = err.type === 'entity.parse.failed' ? 'INVALID_JSON' : 'BAD_REQUEST';
      const message = err.type === 'entity.parse.failed' ? 'Request body is not valid JSON.' : String(err.message);
      res.status(err.status).json({ error: { code, message } });
      return;
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on the server.' } });
  };
  app.use(errorHandler);

  return app;
}
