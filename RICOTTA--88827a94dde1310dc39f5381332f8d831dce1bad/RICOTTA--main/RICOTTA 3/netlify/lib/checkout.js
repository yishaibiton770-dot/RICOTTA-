const store = require("./store");

const TAX_PERCENT = "8.875";

class CheckoutError extends store.HttpError {
  constructor(status, code, message, remaining) {
    super(status, message);
    this.code = code;
    this.remaining = remaining;
  }
}

function quoteCart(state, cartItems) {
  if (!Array.isArray(cartItems) || !cartItems.length || cartItems.length > 80) {
    throw new CheckoutError(400, "cart", "Check the quantities in your cart.");
  }
  const products = new Map(state.settings.products.filter(product => product.active).map(product => [product.id, product]));
  const usedIds = new Set();
  let units = 0;
  const lineItems = cartItems.map(item => {
    const product = products.get(item?.id);
    if (!product || item.unitAmountCents !== product.price) {
      throw new CheckoutError(409, "menu", "The menu or prices changed. Review your updated cart and try again.");
    }
    if (usedIds.has(product.id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 5000) {
      throw new CheckoutError(400, "cart", "Check the quantities in your cart.");
    }
    usedIds.add(product.id);
    units += item.quantity;
    return { name: product.name, quantity: String(item.quantity), base_price_money: { amount: product.price, currency: "USD" } };
  });
  return { lineItems, units };
}

function checkCapacity(state, date, time, units) {
  const day = store.upcomingDays(state).find(day => day.date === date);
  const slot = day?.slots.find(slot => slot.from === time);
  if (!slot) throw new CheckoutError(409, "slot", "This pickup time is unavailable. Please choose another time.");
  if (day.ordersLeft === 0 || day.unitsLeft === 0) {
    throw new CheckoutError(409, "full", "This date is fully booked. Please choose another date.");
  }
  if (units > day.unitsLeft) {
    throw new CheckoutError(409, "capacity",
      `Only ${day.unitsLeft} items are available for that date. Reduce the quantity or select another date.`, day.unitsLeft);
  }
  return slot;
}

function squareOrder({ location, reference, lineItems, slot, pickupDate, recipient, memo }) {
  const order = {
    location_id: location,
    reference_id: reference,
    line_items: lineItems,
    taxes: [{ uid: "default-tax", name: "Sales Tax", type: "ADDITIVE", scope: "ORDER", percentage: TAX_PERCENT }],
  };
  if (slot) {
    const pickupLabel = `Pickup: ${pickupDate} (${slot.from}–${slot.to}) New York`;
    order.fulfillments = [{
      type: "PICKUP", state: "PROPOSED",
      pickup_details: {
        schedule_type: "SCHEDULED", pickup_at: slot.at,
        note: [pickupLabel, memo].filter(Boolean).join("\n"),
        ...(recipient && { recipient }),
      },
    }];
  }
  return order;
}

module.exports = { CheckoutError, TAX_PERCENT, quoteCart, checkCapacity, squareOrder };
