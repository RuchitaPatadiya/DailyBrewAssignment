const fs = require("fs");
const path = require("path");
const { parse } = require("csv-parse/sync");
const { annotateOrder, generateSuggestedReply } = require("./supportHelpers");

const DEFAULT_DATA_DIR = path.resolve(__dirname, "..", "..", "data");

function readCsvFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parse(raw, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
  });
}

function readRepliesMap(repliesJsonPath) {
  if (!repliesJsonPath || !fs.existsSync(repliesJsonPath)) {
    return {};
  }
  try {
    return JSON.parse(fs.readFileSync(repliesJsonPath, "utf-8"));
  } catch {
    return {};
  }
}

function createDataStore(options = {}) {
  const ordersCsvPath = options.ordersCsvPath || path.join(DEFAULT_DATA_DIR, "orders.csv");
  const ticketsCsvPath = options.ticketsCsvPath || path.join(DEFAULT_DATA_DIR, "tickets.csv");
  const repliesJsonPath =
    options.repliesJsonPath !== undefined
      ? options.repliesJsonPath
      : path.join(DEFAULT_DATA_DIR, "ticket_replies.json");

  const rawOrders = readCsvFile(ordersCsvPath);
  const rawTickets = readCsvFile(ticketsCsvPath);
  const savedReplies = readRepliesMap(repliesJsonPath);

  // Build hash-map indexes for O(1) lookups by phone, order ID, and AWB.
  const ordersByPhone = new Map();
  const orderById = new Map();
  const orderByAwb = new Map();

  for (const order of rawOrders) {
    orderById.set(String(order.order_id).toUpperCase(), order);
    if (order.awb) {
      orderByAwb.set(String(order.awb).toUpperCase(), order);
    }
    const list = ordersByPhone.get(order.customer_phone) || [];
    list.push(order);
    ordersByPhone.set(order.customer_phone, list);
  }

  // Sort every customer's order list newest first.
  for (const [phone, list] of ordersByPhone.entries()) {
    list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    ordersByPhone.set(phone, list);
  }

  // Merge tickets with any saved replies (preserving tickets.csv on disk).
  const tickets = rawTickets.map((t) => {
    const saved = savedReplies[t.ticket_id];
    return saved
      ? {
          ...t,
          status: saved.status || t.status,
          replyText: saved.replyText || null,
          repliedAt: saved.repliedAt || null,
        }
      : { ...t, replyText: null, repliedAt: null };
  });

  const ticketById = new Map();
  const ticketsByPhone = new Map();
  for (const ticket of tickets) {
    ticketById.set(String(ticket.ticket_id).toUpperCase(), ticket);
    const list = ticketsByPhone.get(ticket.customer_phone) || [];
    list.push(ticket);
    ticketsByPhone.set(ticket.customer_phone, list);
  }
  for (const [phone, list] of ticketsByPhone.entries()) {
    list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    ticketsByPhone.set(phone, list);
  }

  function getOpenTicketCounts() {
    const counts = new Map();
    for (const ticket of tickets) {
      if (String(ticket.status).toLowerCase() === "open") {
        counts.set(ticket.customer_phone, (counts.get(ticket.customer_phone) || 0) + 1);
      }
    }
    return counts;
  }

  function resolvePhoneFromQuery(query) {
    const cleaned = String(query || "").trim();
    if (!cleaned) return null;
    const upper = cleaned.toUpperCase();

    const byId = orderById.get(upper);
    if (byId) return { phone: byId.customer_phone, matchedBy: "order_id" };

    const byAwb = orderByAwb.get(upper);
    if (byAwb) return { phone: byAwb.customer_phone, matchedBy: "awb" };

    if (ordersByPhone.has(cleaned)) {
      return { phone: cleaned, matchedBy: "phone" };
    }

    // Fallback for formatted numbers like "+91 98765 00011"
    const digits = cleaned.replace(/\D/g, "");
    if (digits.length >= 10) {
      const last10 = digits.slice(-10);
      if (ordersByPhone.has(last10)) {
        return { phone: last10, matchedBy: "phone" };
      }
    }
    return null;
  }

  function searchOrders(query, now = new Date()) {
    const match = resolvePhoneFromQuery(query);
    if (!match) return null;

    const rawList = ordersByPhone.get(match.phone) || [];
    const orders = rawList.map((o) => annotateOrder(o, now));
    const openCounts = getOpenTicketCounts();
    const openTicketCount = openCounts.get(match.phone) || 0;
    const latest = orders[0] || null;
    const customerTickets = ticketsByPhone.get(match.phone) || [];

    return {
      matchedBy: match.matchedBy,
      customer: {
        phone: match.phone,
        name: latest ? latest.customer_name : "Unknown",
        pincode: latest ? latest.pincode : "",
        totalOrders: orders.length,
        openTicketCount,
        multipleOpenTickets: openTicketCount > 1,
        hasDelayedShipment: orders.some((o) => o.isDelayed),
      },
      orders,
      tickets: customerTickets,
    };
  }

  function getTickets(statusFilter = "open", now = new Date()) {
    const openCounts = getOpenTicketCounts();
    const normalizedFilter = String(statusFilter || "open").toLowerCase();

    return tickets
      .filter((t) => normalizedFilter === "all" || String(t.status).toLowerCase() === normalizedFilter)
      .slice()
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
      .map((ticket) => {
        const customerOrders = (ordersByPhone.get(ticket.customer_phone) || []).map((o) =>
          annotateOrder(o, now)
        );
        const latestOrder = customerOrders[0] || null;
        const delayedOrderIds = customerOrders.filter((o) => o.isDelayed).map((o) => o.order_id);
        const customerName = latestOrder ? latestOrder.customer_name : "Customer";
        const openTicketCount = openCounts.get(ticket.customer_phone) || 0;

        return {
          ...ticket,
          customerName,
          latestOrder,
          totalOrders: customerOrders.length,
          alerts: {
            delayedShipment: delayedOrderIds.length > 0,
            delayedOrderIds,
            multipleOpenTickets: openTicketCount > 1,
            openTicketCount,
          },
          suggestedReply: generateSuggestedReply({ customerName, order: latestOrder, now }),
        };
      });
  }

  function getAlerts(now = new Date()) {
    const delayedOrders = rawOrders
      .map((o) => annotateOrder(o, now))
      .filter((o) => o.isDelayed)
      .sort((a, b) => b.daysSinceOrder - a.daysSinceOrder);

    const openCounts = getOpenTicketCounts();
    const repeatTicketCustomers = [];
    for (const [phone, count] of openCounts.entries()) {
      if (count > 1) {
        const latest = ordersByPhone.get(phone)?.[0];
        repeatTicketCustomers.push({
          phone,
          name: latest ? latest.customer_name : "Customer",
          openTicketCount: count,
        });
      }
    }

    return {
      delayedCount: delayedOrders.length,
      delayedOrders,
      repeatTicketCustomersCount: repeatTicketCustomers.length,
      repeatTicketCustomers,
    };
  }

  function saveTicketReply(ticketId, replyText, closeTicket = true) {
    const key = String(ticketId || "").trim().toUpperCase();
    const ticket = ticketById.get(key);
    if (!ticket) {
      return { error: "Ticket not found", status: 404 };
    }
    const cleanedReply = String(replyText || "").trim();
    if (!cleanedReply) {
      return { error: "Reply text cannot be empty", status: 400 };
    }

    ticket.replyText = cleanedReply;
    ticket.repliedAt = new Date().toISOString();
    if (closeTicket) {
      ticket.status = "closed";
    }

    if (repliesJsonPath) {
      const nextSaved = readRepliesMap(repliesJsonPath);
      nextSaved[ticket.ticket_id] = {
        status: ticket.status,
        replyText: ticket.replyText,
        repliedAt: ticket.repliedAt,
      };
      fs.writeFileSync(repliesJsonPath, JSON.stringify(nextSaved, null, 2), "utf-8");
    }

    return { ticket: { ...ticket } };
  }

  return {
    stats: {
      ordersCount: rawOrders.length,
      ticketsCount: tickets.length,
      customersCount: ordersByPhone.size,
    },
    searchOrders,
    getTickets,
    getAlerts,
    saveTicketReply,
  };
}

module.exports = { createDataStore };
