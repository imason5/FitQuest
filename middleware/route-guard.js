const User = require("../models/User.model");
const asyncHandler = require("../utils/asyncHandler");

// Looks up the session's user. Sessions from before a password change, or for
// deleted users, no longer count as logged in.
const loadUser = asyncHandler(async (req, res, next) => {
  const { userId, sessionVersion } = req.session;
  if (userId) {
    const user = await User.findById(userId);
    if (user && user.sessionVersion === sessionVersion) {
      req.user = user;
    }
  }
  next();
});

// For pages
const isLoggedIn = (req, res, next) => {
  if (!req.user) {
    return res.redirect("/login");
  }
  next();
};

// For routes called with fetch()
const isLoggedInApi = (req, res, next) => {
  if (!req.user) {
    return res.status(401).json({ message: "Please log in." });
  }
  next();
};

module.exports = { loadUser, isLoggedIn, isLoggedInApi };
