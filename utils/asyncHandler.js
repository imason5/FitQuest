// Express 4 does not catch rejected promises, and an uncaught one stops the
// server. This passes them on to the error-handling middleware instead.
module.exports = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);
