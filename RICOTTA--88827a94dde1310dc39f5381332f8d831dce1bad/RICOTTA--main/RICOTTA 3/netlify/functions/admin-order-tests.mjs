import { randomUUID } from "node:crypto";
import store from "../lib/store.js";
import auth from "../lib/admin-auth.js";
import checkout from "../lib/checkout.js";
import squareApi from "../lib/square.js";
import { stateStore } from "../lib/blob-store.mjs";

export default async (request, context) => store.handle(async () => {
  if (request.method !== "GET" && request.method !== "POST") return store.reply({}, 405);
  auth.requireAdmin(request);
  if (request.method === "POST") auth.requireSameOrigin(request);

  const { data } = await store.readState(stateStore(context));
  const { site, products, schedule } = data.settings;
  const testState = { ...data, settings: { ...data.settings, schedule: { ...schedule, paused: false } } };
  const { token, location } = squareApi.sandboxConfig();
  const sandboxEnabled = Boolean(token && location);

  if (request.method === "GET") {
    return store.reply({
      products: products.filter(product => product.active).map(({ id, name, price }) => ({ id, name, price })),
      days: store.upcomingDays(testState),
      paused: schedule.paused,
      sandboxEnabled,
    });
  }

  const draft = await store.readJSON(request);
  const { cartItems, mode, pickupDate, pickupTime, attemptId } = draft || {};
  if (mode !== "sample" && mode !== "sandbox") throw new store.HttpError(400, "בחרו סוג בדיקה.");
  const checksPickup = pickupDate !== "" || pickupTime !== "";
  if (checksPickup && (!store.validDate(pickupDate) || typeof pickupTime !== "string")) {
    throw new store.HttpError(400, "בחרו תאריך ושעת איסוף.");
  }

  let lineItems;
  let slot;
  try {
    const quote = checkout.quoteCart(testState, cartItems);
    lineItems = quote.lineItems;
    if (checksPickup) slot = checkout.checkCapacity(testState, pickupDate, pickupTime, quote.units);
  } catch (error) {
    if (!(error instanceof checkout.CheckoutError)) throw error;
    const messages = {
      cart: "בחרו מוצרים שונים והזינו כמות שלמה וחיובית בכל שורה.",
      menu: "המוצרים או המחירים השתנו. פתחו מחדש את הלשונית כדי לטעון את התפריט המעודכן.",
      slot: "שעת האיסוף אינה זמינה. פתחו מחדש את הלשונית ובחרו שעה אחרת.",
      full: "המכסה ליום האיסוף כבר מלאה.",
      capacity: `נותרו ${error.remaining} פריטים במכסה ליום הזה. הקטינו את הכמות או בחרו יום אחר.`,
    };
    throw new store.HttpError(error.status, messages[error.code]);
  }

  const lines = lineItems.map(item => ({
    name: item.name, quantity: Number(item.quantity), unitCents: item.base_price_money.amount,
  }));
  const subtotal = lines.reduce((total, item) => total + item.quantity * item.unitCents, 0);
  const estimatedTax = Math.round(subtotal * Number(checkout.TAX_PERCENT) / 100);
  const ticket = {
    id: "TEST-" + randomUUID().slice(0, 8).toUpperCase(),
    business: site.name,
    pickup: slot ? { date: pickupDate, from: slot.from, to: slot.to } : null,
    lines, subtotal, estimatedTax, total: subtotal + estimatedTax,
  };
  if (mode === "sample") return store.reply({ ticket });
  if (!sandboxEnabled) throw new store.HttpError(503, "חשבון Square Sandbox עדיין לא חובר.");
  if (typeof attemptId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(attemptId)) {
    throw new store.HttpError(400, "רעננו את הלשונית ונסו שוב.");
  }

  const result = await squareApi.squareSandbox("/v2/online-checkout/payment-links", "POST", {
    idempotency_key: attemptId,
    order: checkout.squareOrder({
      location, reference: "test-" + attemptId.replaceAll("-", ""), lineItems, slot, pickupDate,
      recipient: { display_name: "Test order" }, memo: "TEST ONLY",
    }),
    description: "Ricotta test order",
    payment_note: "TEST ONLY",
  });
  const paymentUrl = result.payment_link?.url;
  if (!/^https:\/\/sandbox\.square\.link\/u\/[A-Za-z0-9]+$/.test(paymentUrl || "")) {
    throw new store.HttpError(502, "Square לא החזיר קישור תקין לסביבת הבדיקות.");
  }
  return store.reply({ ticket, paymentUrl });
});

export const config = {
  path: "/api/admin/order-tests",
  rateLimit: { windowLimit: 20, windowSize: 120, aggregateBy: ["ip"] },
};
