import { randomUUID } from "node:crypto";
import store from "../lib/store.js";
import { stateStore } from "../lib/blob-store.mjs";
import squareApi from "../lib/square.js";
import checkout from "../lib/checkout.js";

const RESERVATION_MS = 15 * 60 * 1000;

export default async (request, context) => store.handle(async () => {
  if (request.method !== "POST") return store.reply({}, 405);
  const draft = await store.readJSON(request);
  const { cartItems, pickupDate, pickupTime, customerName, customerEmail, customerPhone, notes } = draft || {};
  if (!Array.isArray(cartItems) || cartItems.length < 1 || cartItems.length > 80 || !store.validDate(pickupDate)) {
    throw new store.HttpError(400, "Choose products and a pickup date.");
  }
  const name = store.text(customerName, 100, true);
  const email = store.text(customerEmail, 120, true);
  const phone = store.text(customerPhone, 32, true);
  const memo = store.text(notes ?? "", 300);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\+?[\d\s().-]{7,32}$/.test(phone)) {
    throw new store.HttpError(400, "Enter a valid email address and phone number.");
  }

  const db = stateStore(context);
  const { data } = await store.readState(db);
  const { lineItems, units } = checkout.quoteCart(data, cartItems);
  const slot = checkout.checkCapacity(data, pickupDate, pickupTime, units);
  const key = randomUUID();
  const { location } = squareApi.squareConfig(context);
  const origin = new URL(request.url).origin;
  const body = {
    idempotency_key: key,
    order: checkout.squareOrder({
      location, reference: key, lineItems, slot, pickupDate, memo,
      recipient: { display_name: name, phone_number: phone, email_address: email },
    }),
    checkout_options: { redirect_url: origin + "/success.html" },
    pre_populated_data: { buyer_email: email },
  };

  const result = await squareApi.square(context, "/v2/online-checkout/payment-links", "POST", body);
  const link = result.payment_link;
  if (!link?.id || !link.order_id || !link.url) throw new Error("Square did not return a complete payment link.");

  try {
    await store.changeState(db, state => {
      if (state.settings.revision !== data.settings.revision) {
        throw new store.HttpError(409, "The store settings changed. Review your cart and try again.");
      }
      checkout.checkCapacity(state, pickupDate, pickupTime, units);
      const bookings = state.bookings[pickupDate] ||= [];
      bookings.push({ units, expires: Date.now() + RESERVATION_MS, link: link.id, order: link.order_id });
      return true;
    });
  } catch (error) {
    try {
      await squareApi.square(context, "/v2/online-checkout/payment-links/" + encodeURIComponent(link.id), "DELETE");
    } catch (cancelError) {
      console.error("Ricotta: could not cancel an undisclosed Square payment link.", cancelError.message);
    }
    throw error;
  }

  return store.reply({ payment_link: { url: link.url } });
});

export const config = {
  path: "/api/checkout",
  rateLimit: { windowLimit: 12, windowSize: 120, aggregateBy: ["ip"] },
};
