require('dotenv').config();
const express = require('express');
const cors = require('cors');
const { pool } = require('./db/pool');
const { HttpError } = require('./lib/errors');
const authRoutes = require('./routes/auth');
const ticketRoutes = require('./routes/tickets');
const dashboardRoutes = require('./routes/dashboard');
const alertRoutes = require('./routes/alerts');

if (!process.env.JWT_SECRET) {
  console.error('JWT_SECRET is not set. Copy .env.example to .env and fill it in.');
  process.exit(1);
}

const app = express();

const origins = (process.env.CORS_ORIGIN || '*').split(',').map((o) => o.trim()).filter(Boolean);
app.use(
  cors({
    origin: origins.includes('*') ? true : origins,
    exposedHeaders: ['Content-Disposition'],
  })
);
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'up', time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ status: 'degraded', database: 'down', error: err.message });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/sla-alerts', alertRoutes);

app.use('/api', (req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
});

// Central error handler: HttpErrors keep their status; known Postgres errors map to 4xx.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) {
    const body = { error: err.message };
    if (err.details !== undefined) body.details = err.details;
    return res.status(err.status).json(body);
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  switch (err.code) {
    case '23505':
      return res.status(409).json({ error: 'That record already exists', detail: err.detail });
    case '23503':
      return res.status(400).json({ error: 'A referenced record does not exist', detail: err.detail });
    case '23514':
      return res.status(400).json({ error: 'A value is not allowed', detail: err.constraint });
    case '22P02':
      return res.status(400).json({ error: 'Invalid input value' });
    default:
      break;
  }
  console.error(err);
  return res.status(500).json({ error: 'Internal server error' });
});

const port = Number(process.env.PORT) || 4000;
if (require.main === module) {
  app.listen(port, () => {
    console.log(`Support ticketing API listening on http://localhost:${port}`);
  });
}

module.exports = app;
