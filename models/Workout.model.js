const { Schema, model } = require("mongoose");

const workoutSchema = new Schema({
  userId: {
    type: Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },
  // Chosen by the browser, so that saving twice doesn't create a copy
  clientId: {
    type: String,
  },
  completed: { type: Boolean, default: false },
  name: {
    type: String,
    required: true,
  },
  date: {
    type: Date,
    default: Date.now,
  },
  totalDuration: {
    type: Number,
    default: 0,
  },
  totalWeight: {
    type: Number,
    default: 0,
  },
  totalDistance: {
    type: Number,
    default: 0,
  },
  totalPoints: {
    type: Number,
    default: 0,
  },
  notes: {
    type: String,
    default: "",
  },
  exerciseLogs: [
    {
      type: Schema.Types.ObjectId,
      ref: "ExerciseLog",
    },
  ],
});

workoutSchema.index(
  { userId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: "string" } } }
);

const Workout = model("Workout", workoutSchema);

module.exports = Workout;
