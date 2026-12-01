const SAFE_METHODS = ["GET", "HEAD", "OPTIONS"];

// Browsers say where a request came from; refuse changes started by other sites.
// Non-browser clients send neither header, and carry no victim's cookies.
const isSameOrigin = (req) => {
  const fetchSite = req.get("sec-fetch-site");
  if (fetchSite) {
    return fetchSite === "same-origin" || fetchSite === "none";
  }

  const origin = req.get("origin");
  if (!origin) {
    return true;
  }

  try {
    return new URL(origin).host === req.get("host");
  } catch (error) {
    return false; // e.g. "null"
  }
};

module.exports = (req, res, next) => {
  if (SAFE_METHODS.includes(req.method) || isSameOrigin(req)) {
    return next();
  }
  const error = new Error("Cross-site request refused");
  error.status = 403;
  next(error);
};
