const express = require("express");
const router = express.Router();

/* --- Import models --- */
const User = require("../models/User.model");
const Workout = require("../models/Workout.model");

/* --- Import middlewares --- */
const {
  findInputError,
  describeSaveError,
} = require("../middleware/inputValidation");
const { isLoggedIn } = require("../middleware/route-guard");
const { parseForm, uploadImage } = require("../middleware/cloudinary.config");

/* --- Import helpers --- */
const asyncHandler = require("../utils/asyncHandler");
const { findOwnWorkout } = require("../utils/ownership");
const { deleteWorkout } = require("../utils/saveWorkout");
const { startSession } = require("../utils/sessionHelpers");

/* --- Import bcryptjs --- */
const bcryptjs = require("bcryptjs");
const roundOfSalt = 13;

const renderProfile = async (req, res, status = 200, errorMessage = "") => {
  // Read again, so a refused update doesn't show the unsaved values
  const loggedInUser = await User.findById(req.user._id);
  const loggedInUserWorkouts = await Workout.find(
    { userId: req.user._id, completed: true },
    null,
    { sort: { date: -1 } }
  ); // return an array
  res.status(status).render("protected/profile", {
    loggedInUser,
    loggedInUserWorkouts,
    errorMessage,
    navSwitch: true,
  });
};

/* --- GET: profile page --- */
router.get(
  "/profile",
  isLoggedIn,
  asyncHandler((req, res) => renderProfile(req, res))
);

/* --- POST: profile page --- */
router.post(
  "/profile",
  isLoggedIn,
  parseForm,
  asyncHandler(async (req, res) => {
    const user = req.user; // always the logged-in user, never an id from the form
    const { username, password, email, age, gender, weight, height, bio } =
      req.body;
    const fail = (status, message) => renderProfile(req, res, status, message);

    // An empty password means it stays the same
    const inputError =
      req.uploadError ||
      findInputError({ username, email, password: password || "unchanged1" });
    if (inputError) {
      return fail(400, inputError);
    }

    const isTaken = await User.exists({
      _id: { $ne: user._id },
      $or: [{ username }, { email }],
    });
    if (isTaken) {
      return fail(400, "Username or email already taken");
    }

    user.set({ username, email, age, gender, weight, height, bio });

    // If user is updating password
    if (password) {
      user.password = await bcryptjs.hash(password, roundOfSalt);
      user.sessionVersion += 1;
    }

    try {
      await user.validate();
      // If user is updating profile picture
      if (req.file) {
        try {
          user.profilePic = await uploadImage(req.file.buffer);
        } catch (error) {
          console.error("Error uploading profile picture:", error);
          return fail(502, "Your picture could not be uploaded.");
        }
      }
      await user.save();
    } catch (error) {
      const message = describeSaveError(error);
      if (!message) throw error;
      return fail(400, message);
    }

    // Keep this session going; the others ended with the old password
    if (password) {
      await startSession(req, user);
    }
    res.redirect("/profile");
  })
);

/* --- POST: delete one workout on profile page --- */
router.post(
  "/profile/workoutsDelete/:workoutId",
  isLoggedIn,
  asyncHandler(async (req, res, next) => {
    const workout = await findOwnWorkout(req.params.workoutId, req.user);
    if (!workout) {
      return next(); // 404
    }
    await deleteWorkout(workout);
    res.redirect("/profile");
  })
);

// /* --- GET: workout page --- */
router.get("/workout", isLoggedIn, (req, res, next) => {
  res.render("protected/workout", {
    userId: req.user.id,
    navSwitch: true,
  });
});

module.exports = router;
