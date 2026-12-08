class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}

const badRequest = (message, details) => new HttpError(400, message, details);
const unauthorized = (message = 'Authentication required') => new HttpError(401, message);
const forbidden = (message) => new HttpError(403, message);
const notFound = (message = 'Not found') => new HttpError(404, message);
const conflict = (message) => new HttpError(409, message);

/** Parses a positive integer route/body id or throws a 400. */
function parseId(value, label = 'id') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0 || String(value).trim() === '') {
    throw badRequest(`${label} must be a positive integer`);
  }
  return n;
}

module.exports = { HttpError, badRequest, unauthorized, forbidden, notFound, conflict, parseId };
