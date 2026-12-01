const session = require("express-session");
const MongoStore = require("connect-mongo");

module.exports = (app) => {
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction && !process.env.SESS_SECRET) {
    throw new Error("SESS_SECRET must be set in production");
  }

  // Only trust X-Forwarded-* headers when deployed behind a proxy. Otherwise
  // clients could fake their IP address and dodge the rate limits.
  app.set("trust proxy", isProduction ? 1 : false);

  // Configure and use the session middleware
  app.use(
    session({
      secret: process.env.SESS_SECRET || "myFallbackSecret",
      resave: true,
      saveUninitialized: false,
      cookie: {
        sameSite: "lax",
        secure: isProduction,
        httpOnly: true,
        // Set the cookie expiration time (in milliseconds)
        maxAge: 60 * 60 * 1000, // 60 mins * 60 secs * 1000 ms === 1 hour
      },

      store: MongoStore.create({
        mongoUrl:
          process.env.MONGODB_URI || "mongodb://127.0.0.1/fitness-tracker",
      }),
    })
  );
};
