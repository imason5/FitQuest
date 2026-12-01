// TEMPORARY: lets you skip the login screen during development.
// To remove: delete this file, its lines in app.js and the forms in
// index.ejs and login.ejs.
const express = require("express");
const bcryptjs = require("bcryptjs");
const { randomBytes } = require("crypto");

const User = require("../models/User.model");
const asyncHandler = require("../utils/asyncHandler");
const { startSession } = require("../utils/sessionHelpers");

const username = "test_user";

// Off unless DEV_LOGIN=true is set, and never on in production
const isDevLoginEnabled = () =>
  process.env.DEV_LOGIN === "true" && process.env.NODE_ENV !== "production";

const findOrCreateTestUser = async () =>
  (await User.findOne({ username })) ||
  User.create({
    username,
    email: "test_user@example.test",
    // Random and not kept, so the button is the only way in
    password: await bcryptjs.hash(randomBytes(32).toString("hex"), 10),
    age: 30,
    gender: "other",
    weight: 75,
    height: 175,
    bio: "Test account",
  });

const router = express.Router();

router.post(
  "/dev-login",
  asyncHandler(async (req, res) => {
    await startSession(req, await findOrCreateTestUser());
    res.redirect("/profile");
  })
);

module.exports = { router, isDevLoginEnabled };
