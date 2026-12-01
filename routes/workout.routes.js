const express = require("express");
const router = express.Router();

const { isLoggedInApi } = require("../middleware/route-guard");
const asyncHandler = require("../utils/asyncHandler");
const { storeExercise } = require("../utils/exerciseHelpers");
const { isId, findOwnWorkout } = require("../utils/ownership");
const {
  calculateTotalWeight,
  calculateTotalPoints,
} = require("../utils/workoutHelpers");

const Exercise = require("../models/Exercise.model");
const ExerciseLog = require("../models/ExerciseLog.model");
const Workout = require("../models/Workout.model");
const User = require("../models/User.model");

// Every route in this file needs a logged-in user
router.use(isLoggedInApi);

const notFound = (res) => res.status(404).json({ message: "Not found." });

const isObject = (value) => typeof value === "object" && value !== null;
const areSets = (sets) => Array.isArray(sets) && sets.every(isObject);
const areExercises = (exercises) =>
  Array.isArray(exercises) &&
  exercises.every((exercise) => isObject(exercise) && areSets(exercise.sets));

// Asks API Ninjas for exercises. Throws if it doesn't answer with a list.
async function fetchExercises(search) {
  const response = await fetch(
    `https://api.api-ninjas.com/v1/exercises?name=${encodeURIComponent(
      search
    )}`,
    {
      headers: { "X-Api-Key": process.env.API_KEY || "" },
      signal: AbortSignal.timeout(10 * 1000),
    }
  );
  if (!response.ok) {
    throw new Error(`API Ninjas responded with status ${response.status}`);
  }
  const exercises = await response.json();
  if (!Array.isArray(exercises)) {
    throw new Error("API Ninjas did not respond with a list");
  }
  return exercises;
}

// Route to search for exercises (API call)
router.get(
  "/search",
  asyncHandler(async (req, res) => {
    const { search } = req.query;
    if (typeof search !== "string" || !search.trim()) {
      return res.status(400).json({ message: "Please enter a search term." });
    }

    let found;
    try {
      found = await fetchExercises(search);
    } catch (error) {
      console.error("Error searching for exercises:", error);
      return res
        .status(502)
        .json({ message: "Exercise search is unavailable right now." });
    }

    const exercises = [];
    for (const exerciseData of found.filter(isObject)) {
      try {
        const _id = await storeExercise(exerciseData, search);
        exercises.push({ ...exerciseData, _id });
      } catch (error) {
        // Leave out exercises that don't fit our model, but show the rest
        if (error.name !== "ValidationError" && error.name !== "CastError") {
          throw error;
        }
        console.error("Skipped an exercise:", error.message);
      }
    }

    res.json(exercises);
  })
);

// Route to save an exercise log
router.post(
  "/exercise-log",
  asyncHandler(async (req, res) => {
    const { workoutId, exerciseId, sets } = req.body;

    const workout = await findOwnWorkout(workoutId, req.user);
    if (!workout) {
      return notFound(res);
    }

    const exerciseLog = await ExerciseLog.create({
      workoutId: workout._id,
      exerciseId,
      sets,
    });
    await Workout.updateOne(
      { _id: workout._id },
      { $push: { exerciseLogs: exerciseLog._id } }
    );

    res.sendStatus(200);
  })
);

// Route to create a new workout
router.post(
  "/create-workout",
  asyncHandler(async (req, res) => {
    const userId = req.user._id;
    const { workoutName } = req.body;

    const workout = await Workout.create({
      name: workoutName,
      userId: userId,
    });

    await User.findByIdAndUpdate(userId, {
      $push: { workouts: workout._id },
    });

    res.status(200).json(workout);
  })
);

// Route to fetch a single workout by ID
router.get(
  "/get-workout/:workoutId",
  asyncHandler(async (req, res) => {
    const workout = await findOwnWorkout(req.params.workoutId, req.user);
    if (!workout) {
      return notFound(res);
    }
    res.status(200).json(workout);
  })
);

// Route to fetch a single exercise log by ID
router.get(
  "/get-exercise-log/:exerciseLogId",
  asyncHandler(async (req, res) => {
    const { exerciseLogId } = req.params;
    const exerciseLog = isId(exerciseLogId)
      ? await ExerciseLog.findById(exerciseLogId)
      : null;
    // A log belongs to whoever owns its workout
    const workout =
      exerciseLog &&
      (await findOwnWorkout(exerciseLog.workoutId.toString(), req.user));
    if (!workout) {
      return notFound(res);
    }
    res.status(200).json(exerciseLog);
  })
);

// Route to fetch a single exercise by ID
router.get(
  "/get-exercise/:exerciseId",
  asyncHandler(async (req, res) => {
    const { exerciseId } = req.params;
    const exercise = isId(exerciseId)
      ? await Exercise.findById(exerciseId)
      : null;
    if (!exercise) {
      return notFound(res);
    }
    res.status(200).json(exercise);
  })
);

// Route to fetch exercise logs for a workout
router.get(
  "/exercise-log/:workoutId",
  asyncHandler(async (req, res) => {
    const workout = await findOwnWorkout(req.params.workoutId, req.user);
    if (!workout) {
      return notFound(res);
    }

    const exerciseLogs = await ExerciseLog.find({
      workoutId: workout._id,
    }).populate("exerciseId");

    res.json(exerciseLogs);
  })
);

// Route to finish a workout
router.put(
  "/finish-workout/:workoutId",
  asyncHandler(async (req, res) => {
    const { exercises, notes } = req.body;

    const workout = await findOwnWorkout(req.params.workoutId, req.user);
    if (!workout) {
      return notFound(res);
    }
    if (!areExercises(exercises)) {
      return res.status(400).json({ message: "Invalid exercises." });
    }

    // Store the exercise logs in the database
    const exerciseLogIds = [];
    for (const exercise of exercises) {
      const exerciseLog = await ExerciseLog.create({
        workoutId: workout._id,
        exerciseId: exercise.exerciseId,
        sets: exercise.sets,
      });
      exerciseLogIds.push(exerciseLog._id);
    }

    // Update the workout with the exerciseLogIds, total weight, and set completed to true
    workout.exerciseLogs = exerciseLogIds;
    workout.totalWeight = calculateTotalWeight(exercises);
    workout.totalPoints = calculateTotalPoints(exercises);
    workout.completed = true;
    workout.notes = notes;

    const updatedWorkout = await workout.save();

    // Send the updated workout as a response
    res.status(200).send(updatedWorkout);
  })
);

module.exports = router;
