# Ricotta storefront administration

The storefront and the management interface use the same Netlify Blobs settings. The original six products are available on first use. Ordering starts paused.

## Netlify setup

1. Deploy this repository to the existing Ricotta Netlify project. The root `netlify.toml` configures the build directory, static files, and functions.
2. Set `RICOTTA_ADMIN_PASSWORD` in the project's environment variables. Use a new secret with at least 16 characters and give it Functions scope where available. Set it separately for Production and Deploy Previews if you want to use both. A new deploy is required after a variable changes.
3. Keep the existing production `SQUARE_ACCESS_TOKEN` and `SQUARE_LOCATION_ID`. For a preview payment test, provide `SQUARE_SANDBOX_ACCESS_TOKEN` and `SQUARE_SANDBOX_LOCATION_ID` with Deploy Preview values.
4. After the deploy, open `/admin`. Confirm the weekly pickup hours, season dates, and daily limits. Clear the pause checkbox and save when ready to accept orders.
5. Verify that `release-pickup-holds` appears as a scheduled function on the production deploy and that the function rate limits pass validation in the deploy log.

## Daily operations

- Changes take effect after saving. Customers can choose available pickup times up to 30 days ahead, grouped into one-hour windows in New York time.
- Both daily limits apply to the pickup date. A payment link holds a place for at least 15 minutes. The scheduled function releases unused places after Square confirms cancellation. Paid places remain counted, with order returns reconciled periodically.
- Messages appear on the public storefront on the chosen dates in New York time. Team reminders are dated notes in the admin interface.
- Product photos accept JPG, PNG, and WebP up to 2 MB. Hiding a product lets you restore it later.

## Order tests

- Open the admin **בדיקות** tab. Choose products and, optionally, a pickup slot. The test uses saved prices and checks the selected slot against the saved hours and current limits. It works while public ordering is paused and does not create reservations.
- Use **הפקת כרטיס בדיקה** and **הדפסת כרטיס בדיקה** for a marked sample ticket. The browser prints to a printer available on the operator's device. For a Square POS printer hardware test, use **Print test** in Square's printer settings.
- To enable the test checkout button, set `SQUARE_SANDBOX_ACCESS_TOKEN` and `SQUARE_SANDBOX_LOCATION_ID` in the Functions scope of the desired deploy context, then redeploy. The button always uses the Sandbox host and accepts only a Sandbox payment link. Use Square test payment details and sample customer information.

Deploy Previews use a deploy-specific store and Square Sandbox. Netlify only runs scheduled functions automatically on production deploys.
