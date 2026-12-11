const MS_PER_DAY = 1000 * 60 * 60 * 24;
const DELAY_THRESHOLD_DAYS = 7;

/**
 * Returns fractional days elapsed between `createdAt` and `now`.
 */
function getDaysSince(createdAt, now = new Date()) {
  const createdMs = new Date(createdAt).getTime();
  if (Number.isNaN(createdMs)) return 0;
  return (now.getTime() - createdMs) / MS_PER_DAY;
}

/**
 * Flags orders that are still "shipped" more than 7 days after creation.
 */
function isDelayedShipment(order, now = new Date()) {
  if (!order) return false;
  const status = String(order.status || "").trim().toLowerCase();
  return status === "shipped" && getDaysSince(order.created_at, now) > DELAY_THRESHOLD_DAYS;
}

/**
 * Adds computed UI/alert fields to an order without mutating the original record.
 */
function annotateOrder(order, now = new Date()) {
  const days = Math.max(0, Math.floor(getDaysSince(order.created_at, now)));
  return {
    ...order,
    total: Number(order.total),
    daysSinceOrder: days,
    isDelayed: isDelayedShipment(order, now),
  };
}

/**
 * Generates an editable status-specific customer reply for support agents.
 */
function generateSuggestedReply({ customerName, order, now = new Date() }) {
  const name = customerName || "there";
  if (!order) {
    return `Hi ${name}, thanks for reaching out to Daily Brew support! Could you please share your order ID so we can check your order details right away?`;
  }

  const status = String(order.status || "").trim().toLowerCase();
  const orderDate = String(order.created_at || "").split("T")[0];
  const tracking = order.awb ? `${order.courier} (AWB: ${order.awb})` : order.courier || "our courier partner";

  switch (status) {
    case "packed":
      return `Hi ${name}, your order ${order.order_id} (${order.items}) is packed and ready for pickup. Orders ship within 1–2 business days, and we'll share your tracking details as soon as it dispatches.`;
    case "shipped":
      if (isDelayedShipment(order, now)) {
        return `Hi ${name}, we sincerely apologize for the delay with your order ${order.order_id} (${order.items}). It was shipped via ${tracking} on ${orderDate} and has been in transit for over 7 days. We are escalating this with ${order.courier || "the courier"} right away and will update you within 24 hours.`;
      }
      return `Hi ${name}, your order ${order.order_id} (${order.items}) has been shipped via ${tracking}. Standard delivery takes 3–7 business days depending on your pin code.`;
    case "delivered":
      return `Hi ${name}, our records show your order ${order.order_id} (${order.items}) was delivered via ${tracking}. If you haven't received it or noticed any issue, please reply here and we'll sort it out right away.`;
    case "returned":
      return `Hi ${name}, your order ${order.order_id} (${order.items}) was marked as returned with ${tracking}. Please let us know if you'd prefer a free reshipment or a full refund.`;
    default:
      return `Hi ${name}, thank you for contacting Daily Brew regarding order ${order.order_id}. Our support team is reviewing your order and will update you shortly.`;
  }
}

module.exports = {
  DELAY_THRESHOLD_DAYS,
  getDaysSince,
  isDelayedShipment,
  annotateOrder,
  generateSuggestedReply,
};
