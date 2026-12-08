const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db/pool');
const { requireAuth, signToken } = require('../middleware/auth');
const { badRequest, unauthorized } = require('../lib/errors');

const router = express.Router();

// A real hash of a random string, compared when the email is unknown so that
// response time does not reveal which emails exist.
const DUMMY_HASH = '$2a$10$SxKZeWlXYRvGmc37i9yosud8TaSyG4Q7zTS3./1lw21TS7ATb6v52';

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || typeof password !== 'string' || !password) {
    throw badRequest('email and password are required');
  }

  const { rows } = await query(
    'SELECT id, name, email, role, password_hash FROM users WHERE LOWER(email) = LOWER($1)',
    [email.trim()]
  );
  const user = rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) throw unauthorized('Invalid email or password');

  const profile = { id: user.id, name: user.name, email: user.email, role: user.role };
  res.json({ token: signToken(profile), user: profile });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// Lists staff so clients can fill assignee and collaborator pickers.
router.get('/users', requireAuth, async (req, res) => {
  const { rows } = await query('SELECT id, name, email, role FROM users ORDER BY role DESC, name ASC');
  res.json({ users: rows });
});

module.exports = router;
