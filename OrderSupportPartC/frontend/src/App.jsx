import React, { useEffect, useState } from "react";

function formatDate(iso) {
  if (!iso) return "—";
  return iso.replace("T", " ");
}

function StatusBadge({ status }) {
  const normalized = String(status || "").toLowerCase();
  return <span className={`badge badge-${normalized}`}>{normalized || "unknown"}</span>;
}

export default function App() {
  const [activeTab, setActiveTab] = useState("tickets");
  const [health, setHealth] = useState(null);
  const [alerts, setAlerts] = useState({
    delayedCount: 0,
    delayedOrders: [],
    repeatTicketCustomersCount: 0,
    repeatTicketCustomers: [],
  });

  // Order search state
  const [query, setQuery] = useState("9876500011");
  const [searchResult, setSearchResult] = useState(null);
  const [searchError, setSearchError] = useState("");
  const [searching, setSearching] = useState(false);

  // Tickets state
  const [ticketFilter, setTicketFilter] = useState("open");
  const [tickets, setTickets] = useState([]);
  const [draftReplies, setDraftReplies] = useState({});
  const [sendingId, setSendingId] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");

  async function loadOverview() {
    const [healthRes, alertsRes] = await Promise.all([
      fetch("/api/health").then((r) => r.json()),
      fetch("/api/alerts").then((r) => r.json()),
    ]);
    setHealth(healthRes);
    setAlerts(alertsRes);
  }

  async function loadTickets(filter = ticketFilter) {
    const data = await fetch(`/api/tickets?status=${encodeURIComponent(filter)}`).then((r) =>
      r.json()
    );
    const list = data.tickets || [];
    setTickets(list);
    setDraftReplies((prev) => {
      const next = { ...prev };
      for (const t of list) {
        if (next[t.ticket_id] === undefined) {
          next[t.ticket_id] = t.replyText || t.suggestedReply || "";
        }
      }
      return next;
    });
  }

  async function runSearch(searchTerm) {
    const trimmed = String(searchTerm || "").trim();
    if (!trimmed) {
      setSearchError("Enter a phone number, order ID, or AWB.");
      setSearchResult(null);
      return;
    }
    setSearching(true);
    setSearchError("");
    try {
      const res = await fetch(`/api/orders/search?q=${encodeURIComponent(trimmed)}`);
      const data = await res.json();
      if (!res.ok) {
        setSearchResult(null);
        setSearchError(data.error || "No matching order found.");
      } else {
        setSearchResult(data);
      }
    } catch {
      setSearchError("Could not reach the backend server on port 4000.");
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    loadOverview().catch(() => {});
    loadTickets("open").catch(() => {});
    runSearch("9876500011").catch(() => {});
  }, []);

  function handleFilterChange(nextFilter) {
    setTicketFilter(nextFilter);
    setTicketMessage("");
    loadTickets(nextFilter).catch(() => {});
  }

  function openCustomerSearch(term) {
    setQuery(term);
    setActiveTab("search");
    runSearch(term);
  }

  async function handleSendReply(ticketId) {
    const replyText = (draftReplies[ticketId] || "").trim();
    if (!replyText) {
      setTicketMessage("Reply cannot be empty before sending.");
      return;
    }
    setSendingId(ticketId);
    setTicketMessage("");
    try {
      const res = await fetch(`/api/tickets/${encodeURIComponent(ticketId)}/reply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ replyText, closeTicket: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTicketMessage(data.error || "Failed to send reply.");
        return;
      }
      setTicketMessage(`Reply sent and ticket ${ticketId} marked closed.`);
      await Promise.all([loadTickets(ticketFilter), loadOverview()]);
    } finally {
      setSendingId("");
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Daily Brew — Order Support</h1>
          <p>Internal dashboard for order lookup, ticket replies, and shipment alerts</p>
        </div>
        {health && (
          <div className="badge-group">
            <span className="badge badge-shipped">{health.ordersCount} orders loaded</span>
            <span className="badge badge-packed">{health.ticketsCount} tickets</span>
          </div>
        )}
      </header>

      <section className="stats-row">
        <div className="stat-card">
          <div className="stat-label">Total Orders</div>
          <div className="stat-value">{health ? health.ordersCount : "—"}</div>
        </div>
        <div className={`stat-card ${alerts.delayedCount > 0 ? "alert-card" : ""}`}>
          <div className="stat-label">Delayed Shipments (&gt;7 days)</div>
          <div className="stat-value">{alerts.delayedCount}</div>
        </div>
        <div className={`stat-card ${alerts.repeatTicketCustomersCount > 0 ? "alert-card" : ""}`}>
          <div className="stat-label">Customers w/ &gt;1 Open Ticket</div>
          <div className="stat-value">{alerts.repeatTicketCustomersCount}</div>
        </div>
      </section>

      <nav className="tabs">
        <button
          className={`tab-btn ${activeTab === "tickets" ? "active" : ""}`}
          onClick={() => setActiveTab("tickets")}
        >
          Support Tickets ({tickets.length})
        </button>
        <button
          className={`tab-btn ${activeTab === "search" ? "active" : ""}`}
          onClick={() => setActiveTab("search")}
        >
          Search Orders
        </button>
        <button
          className={`tab-btn ${activeTab === "alerts" ? "active" : ""}`}
          onClick={() => setActiveTab("alerts")}
        >
          Alerts ({alerts.delayedCount + alerts.repeatTicketCustomersCount})
        </button>
      </nav>

      {activeTab === "tickets" && (
        <section className="panel">
          <div className="topbar">
            <strong>Support Tickets &amp; Editable Replies</strong>
            <div className="badge-group">
              <button
                className={`btn-secondary`}
                onClick={() => handleFilterChange("open")}
                disabled={ticketFilter === "open"}
              >
                Open only
              </button>
              <button
                className={`btn-secondary`}
                onClick={() => handleFilterChange("all")}
                disabled={ticketFilter === "all"}
              >
                All tickets
              </button>
            </div>
          </div>

          {ticketMessage && <p><strong>{ticketMessage}</strong></p>}

          {tickets.length === 0 ? (
            <p className="empty-note">No tickets in this view.</p>
          ) : (
            <div className="ticket-list">
              {tickets.map((t) => {
                const hasAlert = t.alerts.delayedShipment || t.alerts.multipleOpenTickets;
                const latest = t.latestOrder;
                return (
                  <article
                    key={t.ticket_id}
                    className={`ticket-card ${hasAlert ? "has-alert" : ""}`}
                  >
                    <div className="ticket-header">
                      <div>
                        <strong>{t.ticket_id}</strong> · {t.customerName} ({t.customer_phone}) ·{" "}
                        <span>{t.channel}</span> · <small>{formatDate(t.created_at)}</small>
                      </div>
                      <div className="badge-group">
                        <StatusBadge status={t.status} />
                        {t.alerts.delayedShipment && (
                          <span className="badge badge-alert">
                            Delayed Shipment ({t.alerts.delayedOrderIds.join(", ")})
                          </span>
                        )}
                        {t.alerts.multipleOpenTickets && (
                          <span className="badge badge-alert">
                            {t.alerts.openTicketCount} Open Tickets
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="ticket-message">"{t.message}"</div>

                    <div className="latest-order-box">
                      {latest ? (
                        <div>
                          <strong>Latest Order: {latest.order_id}</strong> ·{" "}
                          <StatusBadge status={latest.status} /> · {latest.items} · ₹{latest.total}
                          <br />
                          <small>
                            Ordered {formatDate(latest.created_at)} ({latest.daysSinceOrder}d ago)
                            {latest.courier ? ` · ${latest.courier} (${latest.awb})` : ""}
                          </small>
                        </div>
                      ) : (
                        <div>No orders found for this phone number.</div>
                      )}
                      <button
                        className="btn-secondary"
                        onClick={() => openCustomerSearch(t.customer_phone)}
                      >
                        View all {t.totalOrders} orders
                      </button>
                    </div>

                    <label>
                      <strong>Suggested Reply (edit before sending):</strong>
                    </label>
                    <textarea
                      className="reply-textarea"
                      value={draftReplies[t.ticket_id] ?? ""}
                      onChange={(e) =>
                        setDraftReplies((prev) => ({
                          ...prev,
                          [t.ticket_id]: e.target.value,
                        }))
                      }
                      disabled={t.status === "closed"}
                    />
                    <div className="reply-actions">
                      <button
                        className="btn-secondary"
                        onClick={() =>
                          setDraftReplies((prev) => ({
                            ...prev,
                            [t.ticket_id]: t.suggestedReply,
                          }))
                        }
                        disabled={t.status === "closed"}
                      >
                        Reset to suggested
                      </button>
                      {t.status === "closed" ? (
                        <small>Replied at {formatDate(t.repliedAt)}</small>
                      ) : (
                        <button
                          className="btn"
                          onClick={() => handleSendReply(t.ticket_id)}
                          disabled={sendingId === t.ticket_id}
                        >
                          {sendingId === t.ticket_id ? "Sending..." : "Send Reply"}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {activeTab === "search" && (
        <section className="panel">
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(query);
            }}
          >
            <input
              className="search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by phone (9876500011), order ID (DB10231), or AWB (BD772110)"
            />
            <button className="btn" type="submit" disabled={searching}>
              {searching ? "Searching..." : "Search"}
            </button>
          </form>

          <div className="chips">
            <span>Quick examples:</span>
            {["9876500011", "DB10231", "BD772110", "DL883355", "9876500100"].map((sample) => (
              <button
                key={sample}
                type="button"
                className="chip"
                onClick={() => openCustomerSearch(sample)}
              >
                {sample}
              </button>
            ))}
          </div>

          {searchError && <div className="error-box">{searchError}</div>}

          {searchResult && (
            <>
              <div className="customer-banner">
                <div>
                  <strong>{searchResult.customer.name}</strong> · {searchResult.customer.phone} ·
                  Pin {searchResult.customer.pincode}
                  <br />
                  <small>
                    Matched by <strong>{searchResult.matchedBy}</strong> ·{" "}
                    {searchResult.customer.totalOrders} order(s) (newest first)
                  </small>
                </div>
                <div className="badge-group">
                  {searchResult.customer.hasDelayedShipment && (
                    <span className="badge badge-alert">Delayed Shipment</span>
                  )}
                  {searchResult.customer.multipleOpenTickets && (
                    <span className="badge badge-alert">
                      {searchResult.customer.openTicketCount} Open Tickets
                    </span>
                  )}
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Order ID</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th>Items</th>
                      <th>Total</th>
                      <th>Courier / AWB</th>
                      <th>Alert</th>
                    </tr>
                  </thead>
                  <tbody>
                    {searchResult.orders.map((order) => (
                      <tr key={order.order_id} className={order.isDelayed ? "delayed-row" : ""}>
                        <td><strong>{order.order_id}</strong></td>
                        <td>
                          {formatDate(order.created_at)}
                          <br />
                          <small>{order.daysSinceOrder}d ago</small>
                        </td>
                        <td><StatusBadge status={order.status} /></td>
                        <td>{order.items}</td>
                        <td>₹{order.total}</td>
                        <td>
                          {order.courier ? `${order.courier} · ${order.awb}` : "Not dispatched"}
                        </td>
                        <td>
                          {order.isDelayed ? (
                            <span className="badge badge-alert">Shipped &gt;7d ago</span>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {activeTab === "alerts" && (
        <section className="panel">
          <h3>Customers with &gt;1 Open Ticket ({alerts.repeatTicketCustomersCount})</h3>
          {alerts.repeatTicketCustomers.length === 0 ? (
            <p className="empty-note">No customers currently have more than 1 open ticket.</p>
          ) : (
            <ul>
              {alerts.repeatTicketCustomers.map((c) => (
                <li key={c.phone}>
                  <strong>{c.name}</strong> ({c.phone}) — {c.openTicketCount} open tickets{" "}
                  <button className="chip" onClick={() => openCustomerSearch(c.phone)}>
                    Inspect
                  </button>
                </li>
              ))}
            </ul>
          )}

          <h3>Delayed Shipments — Shipped &gt;7 Days Ago ({alerts.delayedCount})</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Order ID</th>
                  <th>Customer</th>
                  <th>Shipped Date</th>
                  <th>Age</th>
                  <th>Courier / AWB</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {alerts.delayedOrders.slice(0, 50).map((o) => (
                  <tr key={o.order_id} className="delayed-row">
                    <td><strong>{o.order_id}</strong></td>
                    <td>{o.customer_name} ({o.customer_phone})</td>
                    <td>{formatDate(o.created_at)}</td>
                    <td><span className="badge badge-alert">{o.daysSinceOrder}d</span></td>
                    <td>{o.courier} · {o.awb}</td>
                    <td>
                      <button className="chip" onClick={() => openCustomerSearch(o.order_id)}>
                        Open customer
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {alerts.delayedOrders.length > 50 && (
              <p className="empty-note">Showing top 50 most delayed orders out of {alerts.delayedOrders.length}.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
