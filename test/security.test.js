// Needs a local MongoDB. Uses (and drops) its own "fitquest_test" database.
const TEST_URI = "mongodb://127.0.0.1/fitquest_test";
process.env.MONGODB_URI = TEST_URI;
process.env.API_KEY = "test-key";
process.env.SESS_SECRET = "test-secret";
process.env.NODE_ENV = "test";
process.env.DEV_LOGIN = "false";

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const mongoose = require("mongoose");
const cloudinary = require("cloudinary").v2;

// Never contact Cloudinary from tests; just record the attempts
let uploads = 0;
let uploadError = null;
cloudinary.uploader.upload_stream = (options, done) => {
  uploads++;
  const { Writable } = require("node:stream");
  return new Writable({
    write(chunk, enc, cb) {
      cb();
    },
    final(cb) {
      cb();
      done(uploadError, { secure_url: "https://images.example.test/pic.png" });
    },
  });
};

// Never contact API Ninjas from tests; everything else uses the real fetch
const realFetch = global.fetch;
let upstream = async () => Response.json([]);
global.fetch = (url, options) =>
  String(url).startsWith("https://api.api-ninjas.com")
    ? upstream(url, options)
    : realFetch(url, options);

const app = require("../app");
const User = require("../models/User.model");
const Workout = require("../models/Workout.model");
const ExerciseLog = require("../models/ExerciseLog.model");
const Exercise = require("../models/Exercise.model");

const password = "Aa1" + crypto.randomBytes(8).toString("hex");
const newPassword = "Bb2" + crypto.randomBytes(8).toString("hex");
let server;
let base;

const request = (path, options = {}) =>
  realFetch(base + path, {
    redirect: "manual",
    signal: AbortSignal.timeout(5000),
    ...options,
  });
const multipart = (fields, cookie) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.append(key, value);
  return { method: "POST", body, headers: cookie ? { cookie } : {} };
};
const json = (method, body, cookie) => ({
  method,
  body: JSON.stringify(body),
  headers: { "content-type": "application/json", ...(cookie && { cookie }) },
});
const login = (username, pw = password) =>
  request("/login", {
    method: "POST",
    body: new URLSearchParams({ username, password: pw }),
  });
const cookieOf = (response) =>
  (response.headers.get("set-cookie") || "").split(";")[0];

async function signup(name, extra = {}) {
  await request(
    "/signup",
    multipart({
      username: name,
      password,
      email: `${name}@example.test`,
      gender: "other",
      ...extra,
    })
  );
  const cookie = cookieOf(await login(name));
  const user = await User.findOne({ username: name });
  return { cookie, user, id: user && user.id };
}
async function workoutFor(account, fields = {}) {
  return Workout.create({
    name: "w",
    userId: account.id,
    notes: "private",
    completed: true,
    ...fields,
  });
}
const image = (bytes, type) => new File([Buffer.from(bytes)], "a.png", { type });
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0];

before(async () => {
  await mongoose.connection.asPromise();
  assert.equal(mongoose.connection.name, "fitquest_test");
  await mongoose.connection.dropDatabase();
  await User.init();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await mongoose.connection.dropDatabase();
  server.close();
});
beforeEach(() => {
  uploads = 0;
  uploadError = null;
  upstream = async () => Response.json([]);
});

let alice;
let bob;
test("users can sign up, log in and see their profile", async () => {
  alice = await signup("alice", { bio: "<img src=x onerror=alert(1)>" });
  bob = await signup("bob");
  const page = await (
    await request("/profile", { headers: { cookie: alice.cookie } })
  ).text();
  assert.match(page, /Hello,/);
});

test("profile fields are HTML-escaped", async () => {
  const page = await (
    await request("/profile", { headers: { cookie: alice.cookie } })
  ).text();
  assert.ok(!page.includes("<img src=x onerror"));
  assert.ok(page.includes("&lt;img src=x onerror"));
});

test("anonymous profile updates are refused", async () => {
  const res = await request(
    "/profile",
    multipart({
      userId: alice.id,
      username: "alice",
      email: "alice@example.test",
      password: newPassword,
    })
  );
  assert.notEqual(res.status, 200);
  assert.equal(cookieOf(res), "");
  const after = await User.findById(alice.id);
  assert.equal(after.password, alice.user.password);
});

test("a user cannot update someone else by sending their userId", async () => {
  await request(
    "/profile",
    multipart(
      {
        userId: alice.id,
        username: "bob",
        email: "bob@example.test",
        bio: "by bob",
      },
      bob.cookie
    )
  );
  assert.equal((await User.findById(alice.id)).username, "alice");
  assert.equal((await User.findById(alice.id)).bio, alice.user.bio);
  assert.equal((await User.findById(bob.id)).bio, "by bob");
});

test("workouts can only be deleted by their owner", async () => {
  const workout = await workoutFor(alice);
  const path = `/profile/workoutsDelete/${workout.id}`;
  await request(path, { method: "POST" });
  assert.ok(await Workout.findById(workout.id), "anonymous delete");
  const other = await request(path, {
    method: "POST",
    headers: { cookie: bob.cookie },
  });
  assert.equal(other.status, 404);
  assert.ok(await Workout.findById(workout.id), "other user delete");
  await request(path, { method: "POST", headers: { cookie: alice.cookie } });
  assert.equal(await Workout.findById(workout.id), null);
});

test("workouts and logs can only be read by their owner", async () => {
  const workout = await workoutFor(alice);
  const log = await ExerciseLog.create({ workoutId: workout.id, sets: [] });
  for (const path of [
    `/workout/get-workout/${workout.id}`,
    `/workout/exercise-log/${workout.id}`,
    `/workout/get-exercise-log/${log.id}`,
  ]) {
    const status = async (cookie) =>
      (await request(path, { headers: cookie ? { cookie } : {} })).status;
    assert.equal(await status(), 401, path);
    assert.equal(await status(bob.cookie), 404, path);
    assert.equal(await status(alice.cookie), 200, path);
  }
});

test("saving a workout needs a login", async () => {
  const before = await Workout.countDocuments();
  const res = await request("/workout/save-workout", json("POST", {}));
  assert.equal(res.status, 401);
  assert.equal(await Workout.countDocuments(), before);
});

test("malformed ids and bodies get a 4xx, not a crash", async () => {
  const headers = { cookie: alice.cookie };
  assert.equal(
    (await request("/workout/get-workout/nope", { headers })).status,
    404
  );
  for (const exercises of [undefined, "x", [null], [{ sets: [null] }]]) {
    const res = await request(
      "/workout/save-workout",
      json(
        "POST",
        { clientId: "client-id", name: "w", exercises },
        alice.cookie
      )
    );
    assert.equal(res.status, 400);
  }
  const bad = await request("/login", {
    method: "POST",
    body: "{",
    headers: { "content-type": "application/json" },
  });
  assert.equal(bad.status, 400);
});

test("search needs a login and survives upstream failures", async () => {
  assert.equal((await request("/workout/search?search=press")).status, 401);
  const search = (q = "?search=press") =>
    request("/workout/search" + q, { headers: { cookie: alice.cookie } });
  for (const fail of [
    async () => Response.json({ error: "Invalid API key" }, { status: 400 }),
    async () => Response.json({ error: "odd" }),
    async () => new Response("<html>", { status: 502 }),
    async () => {
      throw new TypeError("network down");
    },
  ]) {
    upstream = fail;
    assert.equal((await search()).status, 502);
  }
  assert.equal((await search("")).status, 400);
  assert.equal((await search("?search[a]=b")).status, 400);
});

test("search skips exercises the database rejects", async () => {
  const good = {
    name: "Press",
    type: "strength",
    muscle: "chest",
    difficulty: "beginner",
    instructions: "x",
  };
  upstream = async () =>
    Response.json([{ ...good, name: "Odd", muscle: "unknown" }, null, good]);
  const res = await request("/workout/search?search=press", {
    headers: { cookie: alice.cookie },
  });
  const body = await res.json();
  assert.deepEqual(
    body.map((e) => e.name),
    ["Press"]
  );
  assert.ok(await Exercise.findById(body[0]._id));
});

test("login rejects database operators", async () => {
  const res = await request(
    "/login",
    json("POST", { username: { $gt: "" }, password })
  );
  assert.equal(res.status, 401);
  assert.equal(cookieOf(res), "");
});

test("bad logins get the same answer for known and unknown users", async () => {
  const unknown = await login("nobody");
  const wrong = await login("alice", "wrong-password1");
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  const message = /class="warning-texts">\s*([^<]*?)\s*</;
  assert.equal(
    (await unknown.text()).match(message)[1],
    (await wrong.text()).match(message)[1]
  );
});

test("sessions hold no user data and change id on login", async () => {
  const sessions = await mongoose.connection
    .collection("sessions")
    .find()
    .toArray();
  assert.ok(sessions.length > 0);
  for (const { session } of sessions) {
    assert.ok(!JSON.stringify(session).includes("password"));
  }
  const again = await request("/login", {
    method: "POST",
    body: new URLSearchParams({ username: "bob", password }),
    headers: { cookie: bob.cookie },
  });
  assert.notEqual(cookieOf(again), "");
  assert.notEqual(cookieOf(again), bob.cookie);
  bob.cookie = cookieOf(again);
});

test("changing the password ends other sessions", async () => {
  const carol = await signup("carol");
  const second = cookieOf(await login("carol"));
  const res = await request(
    "/profile",
    multipart(
      { username: "carol", email: "carol@example.test", password: newPassword },
      carol.cookie
    )
  );
  const renewed = cookieOf(res) || carol.cookie;
  const page = async (cookie) =>
    (await request("/profile", { headers: { cookie } })).status;
  assert.equal(await page(second), 302);
  assert.equal(await page(renewed), 200);
  assert.equal((await login("carol", newPassword)).status, 302);
});

test("cross-site form posts are refused", async () => {
  const workout = await workoutFor(alice);
  const path = `/profile/workoutsDelete/${workout.id}`;
  for (const headers of [
    { origin: "https://evil.example" },
    { origin: "null" },
    { "sec-fetch-site": "cross-site" },
  ]) {
    const res = await request(path, {
      method: "POST",
      headers: { cookie: alice.cookie, ...headers },
    });
    assert.equal(res.status, 403);
  }
  const ok = await request(path, {
    method: "POST",
    headers: { cookie: alice.cookie, origin: base },
  });
  assert.equal(ok.status, 302);
});

test("signup is validated on the server", async () => {
  for (const bad of [
    { username: "<b>x</b>" },
    { password: "short1" },
    { email: "nope" },
    { gender: "invalid" },
    { age: "abc" },
  ]) {
    const res = await request(
      "/signup",
      multipart({
        username: "dave",
        password,
        email: "dave@example.test",
        ...bad,
      })
    );
    assert.equal(res.status, 400, JSON.stringify(bad));
  }
  assert.equal(await User.countDocuments({ username: "dave" }), 0);
});

test("users without a gender can log in", async () => {
  await request(
    "/signup",
    multipart({ username: "erin", password, email: "erin+1@example.test" })
  );
  const cookie = cookieOf(await login("erin"));
  const res = await request("/profile", { headers: { cookie } });
  assert.equal(res.status, 200);
});

test("profile updates handle new and taken names", async () => {
  const update = (fields) => request("/profile", multipart(fields, bob.cookie));
  const taken = await update({
    username: "alice",
    email: "bob@example.test",
  });
  assert.equal(taken.status, 400);
  const both = await update({
    username: "bobby",
    email: "bobby@example.test",
  });
  assert.equal(both.status, 302);
  assert.equal((await User.findById(bob.id)).username, "bobby");
});

test("uploads: login, type and size are checked before Cloudinary", async () => {
  const fields = { username: "alice", email: "alice@example.test" };
  const post = (file, cookie) =>
    request("/profile", multipart({ ...fields, imageUrl: file }, cookie));
  await post(image(PNG, "image/png"));
  assert.equal(uploads, 0, "anonymous");
  const html = image(Buffer.from("<script>"), "image/png");
  assert.equal((await post(html, alice.cookie)).status, 400);
  const big = image(Buffer.alloc(6 * 1024 * 1024), "image/png");
  assert.equal((await post(big, alice.cookie)).status, 400);
  assert.equal(uploads, 0, "bad files");
  assert.equal((await post(image(PNG, "image/png"), alice.cookie)).status, 302);
  assert.equal(uploads, 1);
  uploadError = new Error("no Cloudinary keys");
  const failed = await post(image(PNG, "image/png"), alice.cookie);
  assert.equal(failed.status, 502);
});

test("session test routes are gone", async () => {
  assert.equal((await request("/session/set-session")).status, 404);
});

test("production refuses to start without a session secret", () => {
  const { spawnSync } = require("node:child_process");
  const run = spawnSync(
    process.execPath,
    ["-e", "require('./config/session.config')(require('express')())"],
    {
      cwd: require("node:path").join(__dirname, ".."),
      env: { ...process.env, NODE_ENV: "production", SESS_SECRET: "" },
      timeout: 4000,
      encoding: "utf8",
    }
  );
  assert.match(run.stderr, /SESS_SECRET/);
});

// TEMPORARY: goes with routes/dev-login.routes.js
test("test-user login is off by default and in production", async () => {
  assert.equal((await request("/dev-login", { method: "POST" })).status, 404);
  for (const page of ["/", "/login"]) {
    const html = await (await request(page)).text();
    assert.ok(!html.includes("/dev-login"), page);
  }

  const { isDevLoginEnabled } = require("../routes/dev-login.routes");
  const env = { ...process.env };
  try {
    process.env.DEV_LOGIN = "true";
    assert.equal(isDevLoginEnabled(), true);
    process.env.NODE_ENV = "production";
    assert.equal(isDevLoginEnabled(), false);
  } finally {
    process.env.NODE_ENV = env.NODE_ENV;
    process.env.DEV_LOGIN = env.DEV_LOGIN;
  }
});

// Keep last: uses up the failed-login allowance
test("repeated failed logins are rate limited", async () => {
  let status;
  for (let i = 0; i < 30 && status !== 429; i++) {
    status = (await login("nobody")).status;
  }
  assert.equal(status, 429);
});
