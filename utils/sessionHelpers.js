const { promisify } = require("util");

// Starts a fresh session (with a new id) for the user
const startSession = async (req, user) => {
  await promisify(req.session.regenerate.bind(req.session))();
  req.session.userId = user._id.toString();
  req.session.sessionVersion = user.sessionVersion;
  await promisify(req.session.save.bind(req.session))();
};

module.exports = { startSession };
