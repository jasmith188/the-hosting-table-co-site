import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

const timeZone = "America/New_York";
const cookieName = "hosting_booking_session";
const blocking = new Set(["Hold", "Confirmed", "Blocked"]);
const statuses = ["New", "Follow-up", "Hold", "Confirmed", "Blocked", "Closed"];
const channels = ["Website", "Direct", "Airbnb", "Take a Chef", "Other"];
const empty = { active: false, records: [] };
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const idPattern = /^[a-f0-9-]{36}$/i;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...headers },
  });
}

function equal(first, second) {
  const left = Buffer.from(first);
  const right = Buffer.from(second);
  return left.length === right.length && timingSafeEqual(left, right);
}

function validDate(date) {
  if (typeof date !== "string" || !datePattern.test(date)) return false;
  const parsed = new Date(date + "T00:00:00Z");
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0, 10) === date;
}

function availabilityWindow() {
  const min = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
  const end = new Date(min + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 420);
  return { min, max: end.toISOString().slice(0, 10) };
}

function createStore() {
  const url = process.env.BOOKING_SUPABASE_URL;
  const key = process.env.BOOKING_SUPABASE_SECRET;
  if (!url || !key) throw new RequestError(503, "The booking calendar is being set up.");
  const endpoint = new URL("/rest/v1/hosting_booking_state", url);
  if (endpoint.protocol !== "https:") throw new Error("Booking storage requires HTTPS.");
  endpoint.searchParams.set("id", "eq.1");
  endpoint.searchParams.set("select", "revision,state");
  const headers = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;

  async function query(target, options) {
    const response = await fetch(target, { ...options, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error("Booking storage request failed: " + response.status);
    return response.json();
  }

  return {
    async read() {
      const [row] = await query(endpoint, { headers });
      if (!row) throw new Error("Booking storage has not been initialized.");
      return row;
    },
    async write(revision, state) {
      const target = new URL(endpoint);
      target.searchParams.set("revision", "eq." + revision);
      const result = await query(target, {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ revision: revision + 1, state }),
      });
      return result.length === 1;
    },
  };
}

async function update(store, apply) {
  for (let attempt = 0; attempt < 7; attempt += 1) {
    const { revision, state } = await store.read();
    const result = apply(state);
    if (result.unchanged || await store.write(revision, state)) return result;
  }
  throw new RequestError(503, "The calendar is busy. Please try again.");
}

async function readBody(request, limit = 16000) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
    throw new RequestError(415, "Send a JSON request.");
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder();
  let length = 0;
  let raw = "";
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new RequestError(413, "The request is too long.");
    }
    raw += decoder.decode(value, { stream: true });
  }
  try {
    const body = JSON.parse(raw + decoder.decode());
    if (!body || Array.isArray(body) || typeof body !== "object") throw new Error();
    return body;
  } catch {
    throw new RequestError(400, "The request could not be read.");
  }
}

const fields = {
  name: 150, email: 200, phone: 60, location: 350, time: 20,
  guests: 30, service: 120, budget: 100, message: 3000,
  menu: 2500, payment: 150, followUp: 1500,
};

function details(body, previous = {}) {
  const result = {};
  for (const [name, limit] of Object.entries(fields)) {
    const value = body[name] ?? previous[name] ?? "";
    if (typeof value !== "string" || value.length > limit) {
      throw new RequestError(400, "Check the length of the " + name + " field.");
    }
    result[name] = value.trim();
  }
  for (const name of ["price", "groceries", "fees"]) {
    const value = body[name] ?? previous[name] ?? "";
    if (value !== "" && (typeof value !== "string" || !/^\d{1,7}(\.\d{1,2})?$/.test(value))) {
      throw new RequestError(400, "Enter valid dollar amounts.");
    }
    result[name] = value;
  }
  return result;
}

function occupied(records, date, except) {
  return records.some(item => item.id !== except && item.date === date && blocking.has(item.status));
}

function sign(value, secret) {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function adminSession(request, secret) {
  const cookie = request.headers.get("cookie")?.split(";").map(value => value.trim())
    .find(value => value.startsWith(cookieName + "="))?.slice(cookieName.length + 1);
  const [expires, nonce, token] = cookie?.split(".") ?? [];
  return !!(token && Number(expires) > Date.now() && equal(token, sign(expires + "." + nonce, secret)));
}

function sessionCookie(value, maxAge, secure) {
  return { "Set-Cookie": cookieName + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" +
    maxAge + (secure ? "; Secure" : "") };
}

export function bookingHandler({
  getStore = createStore,
  getSecret = () => process.env.BOOKING_ADMIN_SECRET,
  secure = true,
} = {}) {
  return async request => {
    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    try {
      if (request.method === "POST" && request.headers.get("origin") !== url.origin) {
        throw new RequestError(403, "This request must come from the booking page.");
      }
      if (action === "availability" && request.method === "GET") {
        const window = availabilityWindow();
        const { state } = await getStore().read();
        const blocked = [...new Set(state.records.filter(item => blocking.has(item.status) &&
          item.date >= window.min && item.date <= window.max).map(item => item.date))].sort();
        return send({ ...window, active: state.active, blocked });
      }
      if (action === "inquire" && request.method === "POST") {
        const body = await readBody(request);
        if (body.website) return send({ ok: true });
        const record = details(Object.fromEntries(
          ["name", "email", "phone", "location", "time", "guests", "service", "budget", "message"]
            .map(name => [name, body[name]]),
        ));
        const { min, max } = availabilityWindow();
        const date = body.date || "";
        if (!record.name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email) || !record.location ||
            !record.service || !/^\d{1,3}$/.test(record.guests) || Number(record.guests) < 1 ||
            !idPattern.test(body.id ?? "") ||
            (date && (!validDate(date) || date < min || date > max))) {
          throw new RequestError(400, "Check your contact details, guest count and preferred date.");
        }
        await update(getStore(), state => {
          if (state.records.some(item => item.id === body.id)) return { unchanged: true };
          if (!state.active) throw new RequestError(503, "Online inquiries are temporarily unavailable.");
          if (date && occupied(state.records, date)) {
            throw new RequestError(409, "That date has filled. Please choose another date or select Flexible dates.");
          }
          const cutoff = Date.now() - 600000;
          if (state.records.filter(item => item.source === "Website" &&
              item.email.toLowerCase() === record.email.toLowerCase() && Date.parse(item.created) > cutoff).length >= 5) {
            throw new RequestError(429, "Too many requests. Please wait a few minutes or contact Jimmy directly.");
          }
          const now = new Date().toISOString();
          state.records.push({ ...record, id: body.id, date, source: "Website", status: "New", created: now, updated: now, version: randomUUID() });
          return {};
        });
        return send({ ok: true }, 201);
      }
      const secret = getSecret();
      if (!secret || secret.length < 24) throw new RequestError(503, "The private dashboard is being set up.");
      if (action === "login" && request.method === "POST") {
        const { password } = await readBody(request);
        if (typeof password !== "string" || !equal(sign(password, secret), sign(secret, secret))) {
          throw new RequestError(401, "That dashboard access key did not match.");
        }
        const maxAge = 43200;
        const value = (Date.now() + maxAge * 1000) + "." + randomUUID();
        return send({ ok: true }, 200, sessionCookie(value + "." + sign(value, secret), maxAge, secure));
      }
      if (action === "logout" && request.method === "POST") {
        return send({ ok: true }, 200, sessionCookie("", 0, secure));
      }
      if (!adminSession(request, secret)) throw new RequestError(401, "Sign in to the booking dashboard.");

      const store = getStore();
      if (action === "dashboard" && request.method === "GET") {
        return send((await store.read()).state);
      }
      if (action === "activate" && request.method === "POST") {
        const { active } = await readBody(request);
        if (typeof active !== "boolean") throw new RequestError(400, "Choose whether to accept online inquiries.");
        await update(store, state => {
          state.active = active;
          return {};
        });
        return send({ active });
      }
      if (action === "import" && request.method === "POST") {
        const { records } = await readBody(request, 120000);
        if (!Array.isArray(records) || records.length < 1 || records.length > 150) {
          throw new RequestError(400, "Choose an import file with 1–150 booking records.");
        }
        const ids = new Set();
        const imported = records.map(row => {
          if (!row || typeof row !== "object" || !idPattern.test(row.id ?? "") || ids.has(row.id)) {
            throw new RequestError(400, "Each imported record needs a unique ID.");
          }
          const { date, status, source, id } = row;
          const values = details(row);
          if (!channels.includes(source) || !statuses.includes(status) || !values.name ||
              (date !== "" && !validDate(date)) || (blocking.has(status) && !date)) {
            throw new RequestError(400, "An imported record has an invalid name, date, source or status.");
          }
          ids.add(id);
          const now = new Date().toISOString();
          return { ...values, date, status, source, id, created: now, updated: now, version: randomUUID() };
        });
        const result = await update(store, state => {
          let importedCount = 0;
          const existing = new Set(state.records.map(item => item.id));
          for (const record of imported) {
            if (existing.has(record.id)) continue;
            if (blocking.has(record.status) && occupied(state.records, record.date)) {
              throw new RequestError(409, "An existing booking or block conflicts with " + record.date +
                ". No records from this file were imported.");
            }
            state.records.push(record);
            importedCount += 1;
          }
          return { importedCount, unchanged: importedCount === 0 };
        });
        return send({ importedCount: result.importedCount });
      }
      if (action === "record" && request.method === "POST") {
        const body = await readBody(request);
        if (!idPattern.test(body.id ?? "")) throw new RequestError(400, "Invalid record.");
        const result = await update(store, state => {
          const previous = state.records.find(item => item.id === body.id);
          if ((previous?.version ?? null) !== (body.version ?? null)) {
            throw new RequestError(409, "This record changed. Reopen it to see the latest details.");
          }
          const { date, status, source } = body;
          const values = details(body, previous);
          if (!channels.includes(source) || !statuses.includes(status) || !values.name ||
              (date !== "" && !validDate(date)) || (blocking.has(status) && !date)) {
            throw new RequestError(400, "Enter a name, source and status. Bookings, holds and blocks need a date.");
          }
          if (blocking.has(status) && occupied(state.records, date, body.id)) {
            throw new RequestError(409, "A confirmed event, hold or block already protects that date.");
          }
          const updated = new Date().toISOString();
          const record = { ...values, date, status, source, id: body.id, updated, version: randomUUID(), created: previous?.created ?? updated };
          state.records = [...state.records.filter(item => item.id !== body.id), record];
          return { record };
        });
        return send(result.record);
      }
      return send({ error: "Booking action unavailable." }, 404);
    } catch (error) {
      if (error instanceof RequestError) return send({ error: error.message }, error.status);
      console.error("Booking API:", error.message);
      return send({ error: "The booking calendar is temporarily unavailable. Please try again." }, 503);
    }
  };
}

export function memoryStore(initial = empty) {
  let row = { revision: 0, state: structuredClone(initial) };
  return {
    async read() { return structuredClone(row); },
    async write(revision, state) {
      if (row.revision !== revision) return false;
      row = { revision: revision + 1, state: structuredClone(state) };
      return true;
    },
  };
}

export default bookingHandler();
