# The Hosting Table Co. Booking Desk

The widget replaces the public inquiry form through the shared ContactForm component. It preserves the existing Google Ads confirmation page. The private dashboard is at `/booking-desk/`. New website inquiries appear when the dashboard polls every 20 seconds while open.

## Set up Netlify

1. Create a private Supabase project and run `booking/setup.sql` in its SQL editor. This grants the Data API table access exclusively to the service role.
2. In the existing Netlify site set `BOOKING_SUPABASE_URL`, `BOOKING_SUPABASE_SECRET` and `BOOKING_ADMIN_SECRET` for Functions. Use the Supabase server secret or legacy service-role key and a new random dashboard access key. Generate the dashboard key with `openssl rand -hex 32` and keep it in a password manager. Never use a Vite-prefixed variable for a secret.
3. Deploy the branch with the existing `npm run build` configuration. The original form continues handling inquiries while the calendar is being prepared.
4. Sign in at `/booking-desk/`, enter or import confirmed events and holds, then select **Open online inquiries**. Check the Airbnb and Take a Chef calendars, personal commitments and travel days before opening.
5. Set `VITE_BOOKING_WIDGET_ENABLED=true` for Netlify Builds and redeploy. Check both a listed date and an unavailable date from the public website. Submit one test inquiry and confirm its appearance in the desk, then move it to Closed.

Website clients submit inquiries. A **Hold**, **Confirmed** event or **Blocked** record protects the whole Eastern calendar day. An inquiry leaves the date available until Jimmy adds one of these statuses. The server rechecks availability on submission and serializes changes with revision-guarded writes. Closing a hold or block releases the day.

The calendar includes manually entered Airbnb, Take a Chef and other commitments. External channels are currently manual. A change in the desk does not modify their availability, and an outside booking only affects the public website after it is entered. Cross-check and update both marketplaces before accepting an outside booking.

The dashboard can import a private JSON file with a `records` array. Each record requires a stable UUID `id`, `name`, `source`, `status` and `date` (ISO format or an empty string for an undated inquiry). Optional dashboard fields are `email`, `phone`, `location`, `time`, `guests`, `service`, `budget`, `message`, `menu`, `payment`, `followUp`, `price`, `groceries` and `fees`. Field values are strings. Keep imports out of the repository and public website. The import skips previously imported IDs and rejects a batch if blocking records overlap.

If you need to revert the website form, remove `VITE_BOOKING_WIDGET_ENABLED` and redeploy. Existing dashboard records remain in the database.

## Check the implementation

Run `node --test booking/booking.test.mjs` and `npm run build`. The test suite exercises the server API with an isolated in-memory store.
