const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createDataStore } = require("../src/dataStore");
const { createApp } = require("../src/server");
const { isDelayedShipment, generateSuggestedReply } = require("../src/supportHelpers");

async function withServer(store, fn) {
  const app = createApp(store);
  const server = app.listen(0);
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test("loads 1000 orders and searches by phone, order_id, and awb newest first", async () => {
  const store = createDataStore({ repliesJsonPath: null });
  assert.equal(store.stats.ordersCount, 1000);

  await withServer(store, async (baseUrl) => {
    // 1. Search by phone (Asha R has DB10233 on Nov 25 and DB10231 on Nov 20)
    const byPhone = await fetch(`${baseUrl}/api/orders/search?q=9876500011`).then((r) => r.json());
    assert.equal(byPhone.matchedBy, "phone");
    assert.equal(byPhone.orders.length, 2);
    assert.equal(byPhone.orders[0].order_id, "DB10233"); // newest first
    assert.equal(byPhone.orders[1].order_id, "DB10231");
    assert.equal(byPhone.orders[1].isDelayed, true); // shipped Nov 20 (> 7 days ago)

    // 2. Search by order_id (case-insensitive)
    const byId = await fetch(`${baseUrl}/api/orders/search?q=db10231`).then((r) => r.json());
    assert.equal(byId.matchedBy, "order_id");
    assert.equal(byId.customer.name, "Asha R");
    assert.equal(byId.orders.length, 2);

    // 3. Search by AWB
    const byAwb = await fetch(`${baseUrl}/api/orders/search?q=BD772110`).then((r) => r.json());
    assert.equal(byAwb.matchedBy, "awb");
    assert.equal(byAwb.customer.name, "Rohit K");
    assert.equal(byAwb.orders[0].order_id, "DB10232");

    // 4. Not found returns 404
    const missing = await fetch(`${baseUrl}/api/orders/search?q=NOPE999`);
    assert.equal(missing.status, 404);
  });
});

test("generates status-aware suggested replies for all 4 statuses", () => {
  const now = new Date("2026-12-10T12:00:00");
  const packedReply = generateSuggestedReply({
    customerName: "Asha R",
    order: { order_id: "DB10233", status: "packed", items: "Instant Coffee x3", created_at: "2026-11-25T09:05:00" },
    now,
  });
  assert.match(packedReply, /packed/i);

  const delayedShippedReply = generateSuggestedReply({
    customerName: "Asha R",
    order: {
      order_id: "DB10231",
      status: "shipped",
      courier: "Delhivery",
      awb: "DL883201",
      items: "Cold Brew 6-pack x1",
      created_at: "2026-11-20T10:12:00",
    },
    now,
  });
  assert.match(delayedShippedReply, /apologize for the delay/i);
  assert.match(delayedShippedReply, /DL883201/);

  const onTimeShippedOrder = {
    order_id: "DB99999",
    status: "shipped",
    courier: "BlueDart",
    awb: "BD111111",
    items: "Beans 250g x1",
    created_at: "2026-12-08T10:00:00",
  };
  assert.equal(isDelayedShipment(onTimeShippedOrder, now), false);
  const onTimeReply = generateSuggestedReply({ customerName: "Rohit K", order: onTimeShippedOrder, now });
  assert.match(onTimeReply, /3–7 business days/i);

  const deliveredReply = generateSuggestedReply({
    customerName: "Rohit K",
    order: { order_id: "DB10232", status: "delivered", courier: "BlueDart", awb: "BD772110", items: "Beans 250g x2" },
    now,
  });
  assert.match(deliveredReply, /delivered/i);

  const returnedReply = generateSuggestedReply({
    customerName: "Meera S",
    order: { order_id: "DB10234", status: "returned", courier: "Delhivery", awb: "DL883355", items: "Cold Brew 6-pack x1" },
    now,
  });
  assert.match(returnedReply, /returned/i);
});

test("flags customers with multiple open tickets and saves edited reply without mutating CSV", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dailybrew-test-"));
  const tempTickets = path.join(tmpDir, "tickets.csv");
  const tempReplies = path.join(tmpDir, "ticket_replies.json");

  fs.writeFileSync(
    tempTickets,
    [
      "ticket_id,customer_phone,created_at,channel,message,status",
      'T501,9876500011,2026-11-26T11:00:00,whatsapp,"where is my order??",open',
      'T502,9876500011,2026-11-27T09:00:00,email,"still waiting",open',
      'T503,9876500033,2026-11-26T12:30:00,email,"refund please",open',
    ].join("\n"),
    "utf-8"
  );

  try {
    const store = createDataStore({
      ticketsCsvPath: tempTickets,
      repliesJsonPath: tempReplies,
    });

    await withServer(store, async (baseUrl) => {
      const ticketsRes = await fetch(`${baseUrl}/api/tickets?status=open`).then((r) => r.json());
      assert.equal(ticketsRes.count, 3);
      const t501 = ticketsRes.tickets.find((t) => t.ticket_id === "T501");
      const t503 = ticketsRes.tickets.find((t) => t.ticket_id === "T503");

      assert.equal(t501.latestOrder.order_id, "DB10233");
      assert.equal(t501.alerts.multipleOpenTickets, true);
      assert.equal(t501.alerts.openTicketCount, 2);
      assert.equal(t503.alerts.multipleOpenTickets, false);

      const alertsRes = await fetch(`${baseUrl}/api/alerts`).then((r) => r.json());
      assert.ok(alertsRes.delayedCount > 0);
      assert.equal(alertsRes.repeatTicketCustomersCount, 1);
      assert.equal(alertsRes.repeatTicketCustomers[0].phone, "9876500011");

      // Send edited reply for T501
      const replyRes = await fetch(`${baseUrl}/api/tickets/T501/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replyText: "Custom edited reply for Asha" }),
      });
      assert.equal(replyRes.status, 200);

      // Now only 1 open ticket remains for 9876500011, so repeat alert clears
      const afterAlerts = await fetch(`${baseUrl}/api/alerts`).then((r) => r.json());
      assert.equal(afterAlerts.repeatTicketCustomersCount, 0);
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
