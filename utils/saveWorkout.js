const mongoose = require("mongoose");

const Exercise = require("../models/Exercise.model");
const ExerciseLog = require("../models/ExerciseLog.model");
const Workout = require("../models/Workout.model");
const User = require("../models/User.model");
const { isId } = require("./ownership");
const {
  getPointsPerKg,
  calculateSetPoints,
  calculateTotalWeight,
  calculateTotalPoints,
} = require("./workoutHelpers");

// Builds the logs, taking points from our own exercises rather than from the
// browser. Returns null if any exercise doesn't exist.
async function buildLogs(workoutId, exercises) {
  const ids = exercises.map((exercise) => exercise.exerciseId);
  if (!ids.every(isId)) {
    return null;
  }
  const found = await Exercise.find({ _id: { $in: ids } });
  const byId = new Map(found.map((exercise) => [exercise.id, exercise]));
  if (!ids.every((id) => byId.has(id.toLowerCase()))) {
    return null;
  }

  return exercises.map(({ exerciseId, sets }) => {
    const { difficulty } = byId.get(exerciseId.toLowerCase());
    return {
      workoutId,
      exerciseId,
      sets: sets.map(({ weight, reps }) => ({
        weight,
        reps,
        pointsPerKg: getPointsPerKg(difficulty),
      })),
    };
  });
}

// Whether a saved workout has the same notes, exercises and sets
async function isSameWorkout(workout, { notes, exercises }) {
  const logs = await ExerciseLog.find({ workoutId: workout._id });
  const byId = new Map(logs.map((log) => [log.id, log]));
  const saved = workout.exerciseLogs.map((id) => byId.get(id.toString()));
  const flatten = (list) =>
    JSON.stringify(
      list.map(({ exerciseId, sets }) => [
        String(exerciseId).toLowerCase(),
        sets.map(({ weight, reps }) => [weight, reps]),
      ])
    );
  return (
    workout.notes === notes &&
    saved.every(Boolean) &&
    flatten(saved) === flatten(exercises)
  );
}

// Returns an already saved workout, or fails if it differs from this one
async function reuseSaved(workout, input) {
  if (await isSameWorkout(workout, input)) {
    return workout;
  }
  const error = new Error(
    "An earlier version of this workout was already saved. Check your profile before saving this one as well."
  );
  error.status = 409;
  throw error;
}

// Saves a finished workout. The browser picks clientId once per workout, so
// sending the same one again returns the saved workout instead of a copy.
async function saveWorkout(user, input) {
  const { clientId, name, notes, exercises } = input;
  const existing = await Workout.findOne({ userId: user._id, clientId });
  if (existing) {
    return reuseSaved(existing, input);
  }

  const _id = new mongoose.Types.ObjectId();
  const newLogs = await buildLogs(_id, exercises);
  if (!newLogs) {
    return null;
  }

  // Save the logs first, so a saved workout is never missing any
  let workout;
  try {
    const logs = await ExerciseLog.insertMany(newLogs);
    workout = await Workout.create({
      _id,
      clientId,
      userId: user._id,
      name,
      notes,
      completed: true,
      totalWeight: calculateTotalWeight(newLogs),
      totalPoints: calculateTotalPoints(newLogs),
      exerciseLogs: logs.map((log) => log._id),
    });
  } catch (error) {
    await ExerciseLog.deleteMany({ workoutId: _id });
    // Another request with this clientId finished first
    if (error.code === 11000) {
      const winner = await Workout.findOne({ userId: user._id, clientId });
      if (winner) return reuseSaved(winner, input);
    }
    throw error;
  }

  await User.updateOne(
    { _id: user._id },
    { $addToSet: { workouts: workout._id } }
  );
  return workout;
}

// What the browser shows once a workout has been saved
async function summarizeWorkout(workout) {
  const logs = await ExerciseLog.find({ workoutId: workout._id }).populate(
    "exerciseId"
  );
  // Same order as they were added
  const order = workout.exerciseLogs.map(String);
  logs.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));

  return {
    totalWeight: workout.totalWeight,
    totalPoints: workout.totalPoints,
    notes: workout.notes,
    exercises: logs.map((log) => ({
      name: log.exerciseId ? log.exerciseId.name : "Unknown exercise",
      sets: log.sets.map((set) => ({
        weight: set.weight,
        reps: set.reps,
        points: calculateSetPoints(set),
      })),
    })),
  };
}

// Deletes a workout and everything that refers to it
async function deleteWorkout(workout) {
  await ExerciseLog.deleteMany({ workoutId: workout._id });
  await User.updateOne(
    { _id: workout.userId },
    { $pull: { workouts: workout._id } }
  );
  await workout.deleteOne();
}

module.exports = { saveWorkout, summarizeWorkout, deleteWorkout };
