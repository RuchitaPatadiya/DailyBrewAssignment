const express = require("express");
const cors = require("cors");
const { createDataStore } = require("./dataStore");

function createApp(store = createDataStore()) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get("/api/health", (req, res) => {
    res.json({ ok: true, ...store.stats });
  });

  app.get("/api/orders/search", (req, res) => {
    const q = String(req.query.q || "").trim();
    if (!q) {
      return res.status(400).json({ error: "Please provide a phone number, order ID, or AWB." });
    }
    const result = store.searchOrders(q);
    if (!result) {
      return res.status(404).json({ error: `No customer or order found matching "${q}".` });
    }
    return res.json(result);
  });

  app.get("/api/tickets", (req, res) => {
    const status = req.query.status || "open";
    const items = store.getTickets(status);
    res.json({ count: items.length, tickets: items });
  });

  app.get("/api/alerts", (req, res) => {
    res.json(store.getAlerts());
  });

  app.post("/api/tickets/:ticketId/reply", (req, res) => {
    const { replyText, closeTicket = true } = req.body || {};
    const outcome = store.saveTicketReply(req.params.ticketId, replyText, closeTicket);
    if (outcome.error) {
      return res.status(outcome.status).json({ error: outcome.error });
    }
    return res.json({ ok: true, ticket: outcome.ticket });
  });

  return app;
}

if (require.main === module) {
  const PORT = process.env.PORT || 4000;
  const store = createDataStore();
  const app = createApp(store);
  app.listen(PORT, () => {
    console.log(
      `Order Support API listening on http://localhost:${PORT} (${store.stats.ordersCount} orders, ${store.stats.ticketsCount} tickets loaded)`
    );
  });
}

module.exports = { createApp };
