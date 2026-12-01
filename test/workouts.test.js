// Needs a local MongoDB. Uses (and drops) its own database.
process.env.MONGODB_URI = "mongodb://127.0.0.1/fitquest_test_workouts";
process.env.API_KEY = "test-key";
process.env.SESS_SECRET = "test-secret";
process.env.NODE_ENV = "test";
process.env.DEV_LOGIN = "false";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcryptjs = require("bcryptjs");
const mongoose = require("mongoose");

// Never contact API Ninjas from tests
const realFetch = global.fetch;
let upstream = [];
global.fetch = (url, options) =>
  String(url).startsWith("https://api.api-ninjas.com")
    ? Promise.resolve(Response.json(upstream))
    : realFetch(url, options);

const app = require("../app");
const User = require("../models/User.model");
const Workout = require("../models/Workout.model");
const ExerciseLog = require("../models/ExerciseLog.model");
const Exercise = require("../models/Exercise.model");

let server, base, user, other, cookie, otherCookie, easy, hard;

const request = (path, options = {}) =>
  realFetch(base + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    headers: { cookie },
    ...options,
  });
const save = (body, as = cookie) =>
  request("/workout/save-workout", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: as },
    body: JSON.stringify({ name: "w", clientId: "client-1", ...body }),
  });
const set = (weight, reps, extra) => ({ weight, reps, ...extra });
const one = (sets = [set(100, 5)], exerciseId = easy.id) => [
  { exerciseId, sets },
];

async function createUser(username) {
  const password = crypto.randomBytes(12).toString("hex");
  const created = await User.create({
    username,
    email: `${username}@example.test`,
    password: await bcryptjs.hash(password, 4),
  });
  const res = await request("/login", {
    method: "POST",
    headers: {},
    body: new URLSearchParams({ username, password }),
  });
  return [created, res.headers.get("set-cookie").split(";")[0]];
}

before(async () => {
  await mongoose.connection.asPromise();
  assert.equal(mongoose.connection.name, "fitquest_test_workouts");
  await mongoose.connection.dropDatabase();
  await Promise.all([User.init(), Workout.init()]);
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const exercise = { type: "strength", muscle: "chest" };
  easy = await Exercise.create({
    ...exercise,
    name: "Easy",
    difficulty: "beginner",
  });
  hard = await Exercise.create({
    ...exercise,
    name: "Hard",
    difficulty: "expert",
  });
  [user, cookie] = await createUser("alice");
  [other, otherCookie] = await createUser("bob");
});
after(async () => {
  await mongoose.connection.dropDatabase();
  server.close();
});
beforeEach(async () => {
  await Promise.all([Workout.deleteMany(), ExerciseLog.deleteMany()]);
  await User.updateMany({}, { workouts: [] });
});

test("opening the workout page saves nothing", async () => {
  assert.equal((await request("/workout")).status, 200);
  assert.equal(await Workout.countDocuments(), 0);
  for (const [method, path] of [
    ["POST", "/workout/create-workout"],
    ["PUT", "/workout/finish-workout/" + user.id],
    ["POST", "/workout/exercise-log"],
  ]) {
    assert.equal((await request(path, { method })).status, 404, path);
  }
});

test("points come from the server, not the browser", async () => {
  const res = await save({
    totalPoints: 1e9,
    exercises: [
      ...one([set(10, 3, { pointsPerKg: 1e6 })]),
      ...one([set(100, 5)], hard.id),
    ],
    notes: "hi",
  });
  assert.deepEqual(await res.json(), {
    totalWeight: 530,
    totalPoints: 253,
    notes: "hi",
    exercises: [
      { name: "Easy", sets: [{ weight: 10, reps: 3, points: 3 }] },
      { name: "Hard", sets: [{ weight: 100, reps: 5, points: 250 }] },
    ],
  });
  const workout = await Workout.findOne();
  assert.equal(workout.totalPoints, 253);
  assert.equal(workout.completed, true);
  assert.equal(workout.exerciseLogs.length, 2);
  assert.ok((await User.findById(user.id)).workouts.includes(workout.id));
});

test("totals are rounded", async () => {
  const res = await save({ exercises: one([set(1, 3), set(0.5, 1)]) });
  const { totalPoints, exercises } = await res.json();
  assert.equal(exercises[0].sets[0].points, 0.3);
  assert.equal(String(totalPoints).length <= 4, true);
});

test("saving the same workout again makes no copy", async () => {
  const body = { exercises: one() };
  const first = await (await save(body)).json();
  const again = await (await save(body)).json();
  assert.deepEqual(again, first);
  assert.equal(await Workout.countDocuments(), 1);
  assert.equal(await ExerciseLog.countDocuments(), 1);
  assert.equal((await User.findById(user.id)).workouts.length, 1);
});

test("saving at the same moment makes no copy", async () => {
  const body = { exercises: one() };
  const all = await Promise.all(Array.from({ length: 8 }, () => save(body)));
  assert.deepEqual(
    all.map((res) => res.status),
    Array(8).fill(200)
  );
  assert.equal(await Workout.countDocuments(), 1);
  assert.equal(await ExerciseLog.countDocuments(), 1);
  assert.equal((await User.findById(user.id)).workouts.length, 1);
});

test("an edited workout isn't mistaken for the saved one", async () => {
  await save({ exercises: one() });
  const edited = await save({ exercises: one([set(120, 5)]) });
  assert.equal(edited.status, 409);
  assert.match((await edited.json()).message, /already saved/);
  assert.equal((await Workout.findOne()).totalWeight, 500);
});

test("two users can't clash or see each other through a clientId", async () => {
  await save({ exercises: one(), notes: "private" });
  const res = await save({ exercises: one() }, otherCookie);
  assert.equal((await res.json()).notes, "");
  assert.equal(await Workout.countDocuments({ userId: other.id }), 1);
});

test("bad workouts are refused and leave nothing behind", async () => {
  const bad = [
    { exercises: [] },
    { exercises: one([]) },
    { exercises: one([set(-1, 5)]) },
    { exercises: one([set(5, 0)]) },
    { exercises: one([set(5, 1.5)]) },
    { exercises: one([set("5", 5)]) },
    { exercises: one([set(1e9, 5)]) },
    { exercises: one([set(5, 5)], "nope") },
    { exercises: [...one(), ...one([set(5, 5)], user.id)] },
    { exercises: one(), clientId: { $gt: "" } },
    { exercises: one(), clientId: undefined },
    { exercises: one(), notes: "x".repeat(2001) },
  ];
  for (const body of bad) {
    assert.equal((await save(body)).status, 400, JSON.stringify(body));
  }
  assert.equal(await Workout.countDocuments(), 0);
  assert.equal(await ExerciseLog.countDocuments(), 0);
});

test("a failed save leaves no logs behind", async (t) => {
  t.mock.method(Workout, "create", async () => {
    throw new Error("database trouble");
  });
  assert.equal((await save({ exercises: one() })).status, 500);
  assert.equal(await ExerciseLog.countDocuments(), 0);
});

test("deleting a workout deletes its logs", async () => {
  await save({ exercises: one() });
  await save({ exercises: one(), clientId: "client-2" });
  const [workout, kept] = await Workout.find();
  await request(`/profile/workoutsDelete/${workout.id}`, { method: "POST" });
  assert.equal(await ExerciseLog.countDocuments({ workoutId: workout.id }), 0);
  assert.equal(await ExerciseLog.countDocuments({ workoutId: kept.id }), 1);
  assert.deepEqual((await User.findById(user.id)).workouts.map(String), [
    kept.id,
  ]);
});

test("search reads both forms of equipment", async () => {
  const exercise = {
    type: "strength",
    muscle: "chest",
    difficulty: "beginner",
    instructions: "x",
  };
  upstream = [
    { ...exercise, name: "New", equipments: ["leg_press", "weight plate"] },
    { ...exercise, name: "Old", equipment: "barbell" },
    { ...exercise, name: "None", equipments: [] },
    { ...exercise, name: "Easy", equipments: ["bench"] }, // stored without equipment
  ];
  const res = await request("/workout/search?search=x");
  assert.deepEqual(
    (await res.json()).map((e) => e.equipment),
    ["leg press, weight plate", "barbell", "", "bench"]
  );
  assert.equal((await Exercise.findById(easy.id)).equipment, "bench");
});
