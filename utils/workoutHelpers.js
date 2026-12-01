const POINTS_PER_KG = { beginner: 0.1, intermediate: 0.25, expert: 0.5 };
const MAX_WEIGHT = 2000;
const MAX_REPS = 1000;

// Avoids results like 30.000000000000004
const round = (number) => Math.round(number * 100) / 100;

const getPointsPerKg = (difficulty) =>
  POINTS_PER_KG[difficulty] || POINTS_PER_KG.beginner;

const calculateSetPoints = (set) =>
  round(set.weight * set.reps * set.pointsPerKg);

const sumSets = (exerciseLogs, getValue) =>
  round(
    exerciseLogs
      .flatMap((exerciseLog) => exerciseLog.sets)
      .reduce((total, set) => total + getValue(set), 0)
  );

const calculateTotalWeight = (exerciseLogs) =>
  sumSets(exerciseLogs, (set) => set.weight * set.reps);

const calculateTotalPoints = (exerciseLogs) =>
  sumSets(exerciseLogs, calculateSetPoints);

const isValidSet = (set) =>
  typeof set === "object" &&
  set !== null &&
  Number.isFinite(set.weight) &&
  set.weight >= 0 &&
  set.weight <= MAX_WEIGHT &&
  Number.isInteger(set.reps) &&
  set.reps >= 1 &&
  set.reps <= MAX_REPS;

// Checks exercises sent by the browser: at least one, each with at least one set
const areValidExercises = (exercises) =>
  Array.isArray(exercises) &&
  exercises.length > 0 &&
  exercises.length <= 100 &&
  exercises.every(
    (exercise) =>
      typeof exercise === "object" &&
      exercise !== null &&
      Array.isArray(exercise.sets) &&
      exercise.sets.length > 0 &&
      exercise.sets.length <= 100 &&
      exercise.sets.every(isValidSet)
  );

module.exports = {
  getPointsPerKg,
  calculateSetPoints,
  calculateTotalWeight,
  calculateTotalPoints,
  areValidExercises,
};
