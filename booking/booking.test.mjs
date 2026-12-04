import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { bookingHandler, memoryStore } from "../netlify/functions/booking.mjs";

const origin = "https://booking.example";
const key = randomUUID();
const inbox = {
  name: "Preview Client", email: "client@example.com", guests: "8",
  location: "Fredericksburg", service: "Family-style gathering",
};

function harness(active = true) {
  const store = memoryStore({ active, records: [] });
  const handle = bookingHandler({ getStore: () => store, getSecret: () => key });
  return async (action, body, cookie, caller = origin) => handle(new Request(origin + "/?action=" + action, {
    method: body ? "POST" : "GET",
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body ? { origin: caller, "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  }));
}

async function login(call) {
  const response = await call("login", { password: key });
  assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie");
  assert.match(cookie, /HttpOnly; SameSite=Strict;.*Secure/);
  return cookie.split(";")[0];
}

test("availability contains only dates and the admin API requires sign-in", async () => {
  const call = harness(false);
  assert.equal((await call("dashboard")).status, 401);
  assert.equal((await call("login", { password: "incorrect" })).status, 401);
  const cookie = await login(call);
  assert.equal((await call("activate", { active: true }, cookie, "https://untrusted.example")).status, 403);
  const window = await (await call("availability")).json();
  assert.deepEqual(Object.keys(window).sort(), ["active", "blocked", "max", "min"]);
  assert.equal((await call("inquire", { ...inbox, id: randomUUID(), date: window.max })).status, 503);
  assert.equal((await call("activate", { active: true }, cookie)).status, 200);
  const inquiry = { ...inbox, id: randomUUID(), date: window.max };
  assert.equal((await call("inquire", inquiry)).status, 201);
  assert.equal((await call("inquire", inquiry)).status, 201);
  const dashboard = await (await call("dashboard", null, cookie)).json();
  assert.equal(dashboard.records.length, 1);
  assert.equal(dashboard.records[0].email, inbox.email);
  assert.deepEqual((await (await call("availability")).json()).blocked, []);
});

test("simultaneous approvals reserve at most one event and reject stale writes", async () => {
  const call = harness();
  const cookie = await login(call);
  const { max: date } = await (await call("availability")).json();
  const approvals = await Promise.all(["Dinner 1", "Dinner 2"].map(name =>
    call("record", { id: randomUUID(), date, source: "Direct", status: "Confirmed", name }, cookie)));
  assert.deepEqual(approvals.map(result => result.status).sort(), [200, 409]);
  const confirmed = await approvals.find(result => result.ok).json();
  assert.deepEqual((await (await call("availability")).json()).blocked, [date]);
  assert.equal((await call("inquire", { ...inbox, id: randomUUID(), date })).status, 409);
  assert.equal((await call("record", { ...confirmed, status: "Closed" }, cookie)).status, 200);
  assert.equal((await call("record", { ...confirmed, status: "Hold" }, cookie)).status, 409);
  assert.equal((await call("inquire", { ...inbox, id: randomUUID(), date })).status, 201);
});

test("import is private, repeatable and atomic on conflicts", async () => {
  const call = harness();
  const cookie = await login(call);
  const { max: date } = await (await call("availability")).json();
  const booking = { date, source: "Airbnb", status: "Confirmed", name: "Imported booking", id: randomUUID() };
  const colliding = { ...booking, name: "Other booking", id: randomUUID() };
  assert.equal((await call("import", { records: [booking] })).status, 401);
  assert.equal((await call("import", { records: [booking, colliding] }, cookie)).status, 409);
  assert.equal((await (await call("dashboard", null, cookie)).json()).records.length, 0);
  assert.deepEqual(await (await call("import", { records: [booking] }, cookie)).json(), { importedCount: 1 });
  assert.deepEqual(await (await call("import", { records: [booking] }, cookie)).json(), { importedCount: 0 });
});

if (process.env.BOOKING_TEST_IMPORT) {
  test("private tracker import passes the same validation used by the dashboard", async () => {
    const call = harness(false);
    const cookie = await login(call);
    const records = JSON.parse(await readFile(process.env.BOOKING_TEST_IMPORT, "utf8")).records;
    const imported = await call("import", { records }, cookie);
    assert.equal(imported.status, 200, await imported.clone().text());
    assert.deepEqual(await imported.json(), { importedCount: records.length });
  });
}
