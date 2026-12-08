const jwt = require('jsonwebtoken');
const { query } = require('../db/pool');
const { unauthorized, forbidden } = require('../lib/errors');

function jwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  return secret;
}

/** Verifies the Bearer token and loads req.user = { id, name, email, role } from the database. */
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(unauthorized('Missing or malformed Authorization header (expected "Bearer <token>")'));
  }

  let payload;
  try {
    payload = jwt.verify(token, jwtSecret());
  } catch (err) {
    const message = err.name === 'TokenExpiredError' ? 'Session expired, please log in again' : 'Invalid token';
    return next(unauthorized(message));
  }

  const userId = Number(payload.sub);
  if (!Number.isInteger(userId)) return next(unauthorized('Invalid token'));

  try {
    const { rows } = await query('SELECT id, name, email, role FROM users WHERE id = $1', [userId]);
    if (rows.length === 0) return next(unauthorized('User for this token no longer exists'));
    req.user = rows[0];
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Restricts a route to the given roles. Use after requireAuth. */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(forbidden(`This action requires the ${roles.join(' or ')} role`));
    }
    return next();
  };
}

function signToken(user) {
  return jwt.sign({ sub: String(user.id), role: user.role }, jwtSecret(), {
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  });
}

module.exports = { requireAuth, requireRole, signToken };
