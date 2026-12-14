/**
 * Standalone Backend Entrypoint (AWS Lightsail + Node.js 22 + PM2)
 *
 * Starts the EasyToPrint Express API server without requiring the frontend dev server.
 * Default port: process.env.PORT || 5000
 */

import app, { startServer } from './app';

startServer().catch((err) => {
  console.error('[EasyToPrint Backend] Fatal startup error:', err);
  process.exit(1);
});

export default app;
