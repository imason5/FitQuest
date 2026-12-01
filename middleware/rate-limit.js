const { rateLimit } = require("express-rate-limit");

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const limiter = (view, limit, options) =>
  rateLimit({
    windowMs: FIFTEEN_MINUTES,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) =>
      res.status(429).render(view, {
        errorMessage: "Too many attempts. Please try again later.",
        navSwitch: false,
      }),
    ...options,
  });

// Only failed logins count towards the limit
const loginLimiter = limiter("auth/login", 10, {
  skipSuccessfulRequests: true,
});
const signupLimiter = limiter("auth/signup", 30);

module.exports = { loginLimiter, signupLimiter };
