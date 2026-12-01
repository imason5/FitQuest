const Workout = require("../models/Workout.model");

const isId = (value) =>
  typeof value === "string" && /^[0-9a-f]{24}$/i.test(value);

// Finds a workout only if it belongs to the user, otherwise returns null
const findOwnWorkout = async (workoutId, user) =>
  isId(workoutId) ? Workout.findOne({ _id: workoutId, userId: user._id }) : null;

module.exports = { isId, findOwnWorkout };
