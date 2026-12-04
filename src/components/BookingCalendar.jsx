import { useState } from "react";

const monthLabel = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayLabel = new Intl.DateTimeFormat("en-US", { dateStyle: "full", timeZone: "UTC" });
const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const utcDate = date => new Date(date + "T00:00:00Z");

function shiftMonth(month, difference) {
  const date = utcDate(month + "-01");
  date.setUTCMonth(date.getUTCMonth() + difference);
  return date.toISOString().slice(0, 7);
}

export default function BookingCalendar({ availability, selected, onSelect, markDates = [], flexibleLabel = "Flexible dates" }) {
  const [viewMonth, setViewMonth] = useState("");
  const firstMonth = availability.min.slice(0, 7);
  const lastMonth = availability.max.slice(0, 7);
  const month = viewMonth || selected?.slice(0, 7) || firstMonth;
  const start = utcDate(month + "-01");
  const days = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
  const blocked = new Set(availability.blocked);
  const marked = new Set(markDates);

  return <fieldset className="booking-calendar">
    <legend>Preferred date</legend>
    <div className="booking-month">
      <button type="button" aria-label="Previous month" disabled={month <= firstMonth}
        onClick={() => setViewMonth(shiftMonth(month, -1))}>‹</button>
      <strong aria-live="polite">{monthLabel.format(start)}</strong>
      <button type="button" aria-label="Next month" disabled={month >= lastMonth}
        onClick={() => setViewMonth(shiftMonth(month, 1))}>›</button>
    </div>
    <div className="booking-days">
      {dayNames.map(day => <span className="booking-weekday" key={day}>{day}</span>)}
      {Array.from({ length: start.getUTCDay() }, (_, index) => <span key={"space-" + index} />)}
      {Array.from({ length: days }, (_, index) => {
        const day = index + 1;
        const date = month + "-" + String(day).padStart(2, "0");
        const unavailable = blocked.has(date) || date < availability.min || date > availability.max;
        return <button type="button" key={date} disabled={unavailable} data-booked={marked.has(date)}
          aria-label={dayLabel.format(utcDate(date)) + (unavailable ? ", unavailable" : marked.has(date) ? ", blocked on website" : "")}
          aria-pressed={selected === date} onClick={() => onSelect(date)}>{day}</button>;
      })}
    </div>
    <button className="booking-flexible" type="button" aria-pressed={selected === ""}
      onClick={() => onSelect("")}>{flexibleLabel}</button>
    <p className="booking-date-choice" aria-live="polite">
      {selected ? dayLabel.format(utcDate(selected)) : flexibleLabel === "Show all dates" ? "Viewing all dates" : selected === "" ? "Flexible dates selected" : "Pick a date or select Flexible dates"}
    </p>
  </fieldset>;
}
