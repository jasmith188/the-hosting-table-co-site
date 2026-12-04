import { useEffect, useRef, useState } from "react";
import { bookingApi } from "../bookingApi.js";
import BookingCalendar from "./BookingCalendar.jsx";
import LegacyContactForm from "./LegacyContactForm.jsx";
import "../booking-calendar.css";

const services = [
  "Multi-course plated dinner", "Family-style gathering", "Romantic date night",
  "Corporate / executive dining", "Vacation rental / Airbnb dinner", "Brunch or breakfast experience",
  "In-home meal prep", "Postpartum meal support",
];

export default function ContactForm() {
  return import.meta.env.VITE_BOOKING_WIDGET_ENABLED === "true" ? <CalendarContactForm /> : <LegacyContactForm />;
}

function CalendarContactForm() {
  const [availability, setAvailability] = useState(null);
  const [selected, setSelected] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const requestId = useRef(null);

  async function refresh() {
    setLoadError("");
    try {
      setAvailability(await bookingApi("availability"));
    } catch {
      setLoadError("The calendar is temporarily unavailable.");
    }
  }

  useEffect(() => { void refresh(); }, []);

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    if (selected === null) {
      setError("Choose a preferred date or select Flexible dates.");
      return;
    }
    setError("");
    setSending(true);
    requestId.current ??= crypto.randomUUID();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await bookingApi("inquire", { ...values, id: requestId.current, date: selected });
      window.location.assign("/success.html");
    } catch (failure) {
      setError(failure.message);
      if (failure.status === 409) {
        setSelected(null);
        await refresh();
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="contact-section section-wrap" id="contact">
      <div className="contact-copy">
        <p className="eyebrow">Inquire</p>
        <h2>Plan your private chef experience.</h2>
        <p>
          Share your event date, guest count, location, and the style of dinner you have in mind.
          Chef Jimmy will follow up directly to customize the menu and quote.
        </p>
        <div className="direct-contact-card">
          <strong>Prefer to reach out directly?</strong>
          <a href="tel:+15403108358">Call or text 540-310-8358</a>
          <a href="mailto:booking@thehostingtableco.com">booking@thehostingtableco.com</a>
        </div>
         <div className="direct-contact-card payment-card">
          <strong>Optional Gratuities</strong>

          <a
            href="https://donate.stripe.com/6oUfZj9k8ese4WBbFE3wQ01"
            target="_blank"
            rel="noopener noreferrer"
          >
            Leave a Gratuity 
          </a>

          {/* <p><strong>Zelle:</strong> jimmy@thehostingtableco.com</p> */}

          {/* <p><strong>Venmo:</strong> @jasmith188</p> */}

          <small>
            Thank you for supporting The Hosting Table Co. Event deposits and balances are arranged by invoice.
          </small>
        </div>
      </div>

      <div className="contact-form">
        {loadError ? <>
          <p role="alert">{loadError} You can still reach Jimmy by phone or email.</p>
          <button type="button" onClick={refresh}>Try the calendar again</button>
        </> : !availability ? <p role="status">Loading availability…</p> :
          !availability.active ? <p>For availability and inquiries, please call, text or email Jimmy.</p> :
          <form onSubmit={submit}>
            <BookingCalendar availability={availability} selected={selected} onSelect={setSelected} />
            <div className="hidden-field" hidden>
              <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
            </div>
            <div className="form-grid">
              <label>Name<input name="name" autoComplete="name" maxLength={150} required /></label>
              <label>Email<input type="email" name="email" autoComplete="email" maxLength={200} required /></label>
              <label>Phone (optional)<input type="tel" name="phone" autoComplete="tel" maxLength={60} /></label>
              <label>Guest count<input type="number" name="guests" min="1" max="999" required /></label>
              <label>Event city or ZIP code<input name="location" maxLength={350} required /></label>
              <label>Preferred start time (optional)<input type="time" name="time" /></label>
              <label>Service
                <select name="service" defaultValue="" required>
                  <option value="" disabled>Choose a service</option>
                  {services.map(service => <option key={service}>{service}</option>)}
                </select>
              </label>
              <label>Budget (optional)<input name="budget" maxLength={100} placeholder="Total or per guest" /></label>
            </div>
            <label>Tell me about your event (optional)
              <textarea name="message" rows="4" maxLength={3000}
                placeholder="Occasion, menu ideas, dietary needs or other dates that work" />
            </label>
            <p>Jimmy will confirm availability and send a quote. A 50% deposit reserves your date.</p>
            {error && <p role="alert">{error}</p>}
            <button type="submit" disabled={sending} aria-busy={sending}>
              {sending ? "Sending…" : "Send my inquiry"}
            </button>
          </form>}
      </div>
    </section>
  );
}
