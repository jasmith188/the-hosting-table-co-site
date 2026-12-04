export async function bookingApi(action, body) {
  const response = await fetch("/.netlify/functions/booking?action=" + action, body === undefined ? {
    cache: "no-store",
  } : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(data.error || "The booking calendar is temporarily unavailable."), {
      status: response.status,
    });
  }
  return data;
}
