import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { bookingApi } from "./bookingApi.js";
import BookingCalendar from "./components/BookingCalendar.jsx";
import "./booking-calendar.css";
import "./booking-desk.css";

const statuses = ["New", "Follow-up", "Hold", "Confirmed", "Blocked", "Closed"];
const channels = ["Website", "Direct", "Airbnb", "Take a Chef", "Other"];
const blocking = ["Hold", "Confirmed", "Blocked"];
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const dateLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const readableDate = date => date ? dateLabel.format(new Date(date + "T00:00:00Z")) : "Flexible date";

function Editor({ record, onSave, onClose }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await onSave({ ...fields, id: record.id, version: record.version });
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function field(title, name, props = {}) {
    return <label key={name}>{title}<input name={name} defaultValue={record[name] ?? ""} {...props} /></label>;
  }

  return <section className="desk-panel editor" aria-label="Booking details">
    <div className="desk-row"><h2>{record.updated ? record.name : "Add a record"}</h2>
      <button type="button" className="quiet" onClick={onClose}>Close</button></div>
    <form onSubmit={submit}>
      <div className="desk-fields">
        {field("Client or block name", "name", { required: true, maxLength: 150 })}
        {field("Event date", "date", { type: "date" })}
        <label>Status<select name="status" defaultValue={record.status}>
          {statuses.map(status => <option key={status}>{status}</option>)}
        </select></label>
        <label>Source<select name="source" defaultValue={record.source}>
          {channels.map(source => <option key={source}>{source}</option>)}
        </select></label>
        {field("Email", "email", { type: "email", maxLength: 200 })}
        {field("Phone", "phone", { maxLength: 60 })}
        {field("Venue or address", "location", { maxLength: 350 })}
        {field("Service time (ET)", "time", { maxLength: 20 })}
        {field("Guest count", "guests", { maxLength: 30 })}
        {field("Service", "service", { maxLength: 120 })}
        {field("Client budget", "budget", { maxLength: 100 })}
        {field("Payment status", "payment", { maxLength: 150 })}
        {field("Price before tax ($)", "price", { type: "number", min: 0, step: ".01" })}
        {field("Grocery cost ($)", "groceries", { type: "number", min: 0, step: ".01" })}
        {field("Other costs and fees ($)", "fees", { type: "number", min: 0, step: ".01" })}
      </div>
      <label>Client notes<textarea name="message" defaultValue={record.message ?? ""} rows={3} maxLength={3000} /></label>
      <label>Menu<textarea name="menu" defaultValue={record.menu ?? ""} rows={3} maxLength={2500} /></label>
      <label>Follow-up<textarea name="followUp" defaultValue={record.followUp ?? ""} rows={3} maxLength={1500} /></label>
      <p className="desk-muted">A hold, confirmed event or block marks the day unavailable on your website.</p>
      {error && <p className="desk-error" role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Saving…" : "Save record"}</button>
    </form>
  </section>;
}

function Desk() {
  const [state, setState] = useState(null);
  const [view, setView] = useState("loading");
  const [filter, setFilter] = useState("Open");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [editor, setEditor] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [lastUpdate, setLastUpdate] = useState("");
  const [availability, setAvailability] = useState(null);

  async function refresh() {
    try {
      const data = await bookingApi("dashboard");
      setState(data);
      setView("desk");
      setLastUpdate(new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "America/New_York" }));
      setError("");
    } catch (failure) {
      if (failure.status === 401) {
        setState(null);
        setEditor(null);
        setView("login");
      } else setError(failure.message);
    }
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (view !== "desk") return;
    const poll = () => { if (!document.hidden) void refresh(); };
    void bookingApi("availability").then(setAvailability).catch(() => {});
    const timer = window.setInterval(poll, 20000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [view]);

  async function login(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const password = new FormData(event.currentTarget).get("password");
    try {
      await bookingApi("login", { password });
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  function add(status) {
    setEditor({ id: crypto.randomUUID(), date: selected ?? "", source: "Direct", status,
      name: status === "Blocked" ? "Unavailable" : "" });
    setMessage("");
  }

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await bookingApi("activate", { active: !state.active });
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  async function importRecords(event) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (file.size > 120000) throw new Error("Choose an import file under 120 KB.");
      let records;
      try {
        ({ records } = JSON.parse(await file.text()));
      } catch {
        throw new Error("The import file must contain valid booking JSON.");
      }
      const data = await bookingApi("import", { records });
      setMessage(data.importedCount ? data.importedCount + " records imported." : "These records are already in the desk.");
      await refresh();
    } catch (failure) {
      setError(failure.message);
    } finally {
      input.value = "";
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await bookingApi("logout", {});
      setState(null);
      setEditor(null);
      setView("login");
    } catch (failure) {
      setError(failure.message);
    }
  }

  const now = availability?.min ?? "";
  const records = (state?.records ?? []).filter(record => {
    if (selected !== null && record.date !== selected) return false;
    if (filter === "Open" && (record.status === "Closed" || (record.date < now && blocking.includes(record.status)))) return false;
    if (filter !== "Open" && filter !== "All" && record.status !== filter) return false;
    const needle = search.trim().toLowerCase();
    return !needle || [record.name, record.source, record.email, record.location].some(value => value?.toLowerCase().includes(needle));
  }).sort((left, right) => (left.date || "9999").localeCompare(right.date || "9999") ||
    right.created.localeCompare(left.created));

  return <main className="desk-shell">
    <header className="desk-header">
      <div><p className="desk-brand">The Hosting Table Co.</p><h1>Booking Desk</h1></div>
      {view === "desk" && <button type="button" className="quiet" onClick={logout}>Sign out</button>}
    </header>
    {error && <p className="desk-error" role="alert">{error}</p>}
    {view === "loading" && (error ? <button onClick={refresh}>Try again</button> : <p role="status">Loading…</p>)}
    {view === "login" && <form className="desk-panel desk-login" onSubmit={login}>
      <h2>Private dashboard</h2>
      <label>Access key<input name="password" type="password" autoComplete="current-password" required /></label>
      <button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
    </form>}
    {view === "desk" && state && <>
      <div className="desk-overview">
        <section className="desk-panel contact-form">
          <div className="desk-row"><h2>Availability</h2>{selected !== null &&
            <button className="quiet" type="button" onClick={() => setSelected(null)}>Clear date filter</button>}</div>
          {availability && <BookingCalendar availability={{ ...availability, blocked: [] }}
            selected={selected} onSelect={date => setSelected(date || null)}
            markDates={state.records.filter(item => blocking.includes(item.status)).map(item => item.date)}
            flexibleLabel="Show all dates" />}
          <div className="desk-actions">
            <button type="button" onClick={() => add("Blocked")}>Block a day</button>
            <button type="button" className="quiet" onClick={() => add("New")}>Add booking or lead</button>
          </div>
        </section>
        <section className="desk-panel">
          <h2>Website inquiries</h2>
          <p className="desk-availability-status">{state.active ? "Accepting inquiries" : "Paused"}</p>
          <p>Requests appear here automatically. Add Airbnb, Take a Chef and personal commitments here as they come in.</p>
          {!state.active && <p>Add your existing commitments before opening the calendar.</p>}
          <button type="button" className="quiet" disabled={busy} onClick={toggle}>
            {state.active ? "Pause online inquiries" : "Open online inquiries"}
          </button>
          <details className="desk-import">
            <summary>Import existing bookings</summary>
            <label>Booking JSON file<input type="file" accept=".json,application/json" disabled={busy}
              onChange={importRecords} /></label>
          </details>
          <p className="desk-muted">Last checked at {lastUpdate} ET. Refreshes every 20 seconds while open.</p>
        </section>
      </div>
      {message && <p className="desk-notice" role="status">{message}</p>}
      <div className="desk-workarea">
        <section className="desk-panel">
          <h2>{selected ? readableDate(selected) : "Bookings and inquiries"}</h2>
          <div className="desk-fields">
            <label>Search<input type="search" value={search} placeholder="Client, email or location"
              onChange={event => setSearch(event.target.value)} /></label>
            <label>Status<select value={filter} onChange={event => setFilter(event.target.value)}>
              {["Open", "All", ...statuses].map(status => <option key={status}>{status}</option>)}
            </select></label>
          </div>
          {!records.length && <p>No matching records.</p>}
          <ul className="desk-records">
            {records.map(record => <li key={record.id}>
              <button type="button" className="desk-record" onClick={() => { setEditor(record); setMessage(""); }}>
                <span><strong>{record.name}</strong><small>{readableDate(record.date)} · {record.source}</small></span>
                <span className="desk-record-right"><span>{record.status}</span>
                  {record.price && record.groceries && <small>{money.format(Number(record.price) -
                    Number(record.groceries) - Number(record.fees || 0))} after entered costs</small>}</span>
              </button>
            </li>)}
          </ul>
        </section>
        {editor && <Editor key={editor.id} record={editor} onClose={() => setEditor(null)}
          onSave={async record => {
            await bookingApi("record", record);
            setEditor(null);
            setMessage("Record saved.");
            if (selected !== null && selected !== record.date) setSelected(null);
            await refresh();
          }} />}
      </div>
    </>}
  </main>;
}

createRoot(document.getElementById("booking-desk-root")).render(<Desk />);
