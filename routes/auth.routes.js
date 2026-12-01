const express = require("express");
const router = express.Router();

/* --- Import models --- */
const User = require("../models/User.model");

/* --- Import middlewares --- */
const {
  findInputError,
  describeSaveError,
} = require("../middleware/inputValidation");
const { loginLimiter, signupLimiter } = require("../middleware/rate-limit");
const { parseForm, uploadImage } = require("../middleware/cloudinary.config");

/* --- Import helpers --- */
const asyncHandler = require("../utils/asyncHandler");
const { startSession } = require("../utils/sessionHelpers");

/* --- Import bcryptjs --- */
const bcryptjs = require("bcryptjs");
const roundOfSalt = 13;

// Compared against when the username is unknown, so that takes just as long
const dummyHash = bcryptjs.hash("not a real password", roundOfSalt);

/* --- GET: signup page --- */
router.get("/signup", (req, res, next) => {
  res.render("auth/signup");
});

/* --- POST: signup page --- */
router.post(
  "/signup",
  signupLimiter,
  parseForm,
  asyncHandler(async (req, res) => {
    const { username, password, email, age, gender, weight, height, bio } =
      req.body;
    const fail = (status, errorMessage) =>
      res
        .status(status)
        .render("auth/signup", { errorMessage, navSwitch: false });

    const inputError = req.uploadError || findInputError(req.body);
    if (inputError) {
      return fail(400, inputError);
    }
    if (await User.exists({ username })) {
      return fail(400, "This username is in use");
    }
    if (await User.exists({ email })) {
      return fail(400, "This email is in use");
    }

    const newUser = new User({
      username,
      password: await bcryptjs.hash(password, roundOfSalt),
      email,
      age,
      gender,
      weight,
      height,
      bio,
    });

    try {
      await newUser.validate();
      // If user uploads profile picture, then update the profilePic url
      if (req.file) {
        try {
          newUser.profilePic = await uploadImage(req.file.buffer);
        } catch (error) {
          console.error("Error uploading profile picture:", error);
          return fail(502, "Your picture could not be uploaded.");
        }
      }
      await newUser.save();
    } catch (error) {
      const message = describeSaveError(error);
      if (!message) throw error;
      return fail(400, message);
    }

    // After Signing up, then redirect to login page
    res.redirect("/login");
  })
);

/* --- GET: login page --- */
router.get("/login", (req, res, next) => {
  res.render("auth/login", { navSwitch: false });
});

/* --- POST: login page --- */
router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const { username, password } = req.body;
    // Only strings: objects could be read as database operators
    const isText = typeof username === "string" && typeof password === "string";

    const user = isText ? await User.findOne({ username }) : null;
    const isCorrect = await bcryptjs.compare(
      isText ? password : "",
      user ? user.password : await dummyHash
    );

    if (!user || !isCorrect) {
      return res.status(401).render("auth/login", {
        username: isText ? username : "",
        errorMessage: "Username or password is not correct.",
        navSwitch: false,
      });
    }

    await startSession(req, user);
    res.redirect("/profile");
  })
);

/* --- GET: logout request --- */
router.get("/logout", (req, res, next) => {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.redirect("/");
  });
});

module.exports = router;
