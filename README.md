# Daily Brew Assignment — Part B (Brew Buddy)

## Overview
**Brew Buddy** is Daily Brew's customer support AI assistant inside `BrewBuddyPartB/`.
- `baseline.py` sends all 17 knowledge base entries (`kb/kb-001.md`–`kb-017.md`) on every request.
- `optimized.py` keeps the same LLM (`gemini-3.5-flash-lite`) and system prompt, but embeds the KB once with `gemini-embedding-001` (cached in `kb_embeddings.json`) and retrieves only the **top 3** most relevant KB entries per question via cosine similarity.

---

## How to Run (under 5 minutes)

### 1. Prerequisites
- Python 3.10+ (tested on Python 3.14.2)
- Installed packages: `requests`, `python-dotenv`, `numpy`
  ```powershell
  pip install requests python-dotenv numpy
  ```
- A `.env` file at the repository root containing your `GEMINI_API_KEY`.

### 2. Run Baseline vs. Optimized Evaluation
From the repository root (`DailyBrewAssignment/`):

```powershell
cd BrewBuddyPartB
python baseline.py
python optimized.py
```

- `baseline.py` reads `eval/questions.txt` (15 questions) and writes `results_baseline.json`.
- `optimized.py` builds/loads `kb_embeddings.json` and writes `results_optimized.json`.

### 3. Inspect Summary Metrics
From the repository root:

```powershell
python -c "import json; r = json.load(open('BrewBuddyPartB/results_baseline.json', encoding='utf-8')); print('Baseline -> avg_in:', round(sum(x['input_tokens'] for x in r)/len(r), 2), 'avg_out:', round(sum(x['output_tokens'] for x in r)/len(r), 2), 'avg_s:', round(sum(x['latency_s'] for x in r)/len(r), 2))"
python -c "import json; r = json.load(open('BrewBuddyPartB/results_optimized.json', encoding='utf-8')); print('Optimized -> avg_in:', round(sum(x['input_tokens'] for x in r)/len(r), 2), 'avg_out:', round(sum(x['output_tokens'] for x in r)/len(r), 2), 'avg_s:', round(sum(x['latency_s'] for x in r)/len(r), 2))"
```

---

## Part B Results (15 Eval Questions)

### Cost Formula
Using Gemini API paid-tier reference rates (with USD → INR at `₹92.60`) so both versions can be compared fairly on cost per 1,000 questions:
- **`gemini-3.5-flash-lite`:** `$0.30` / 1M input tokens, `$2.50` / 1M output tokens
- **`gemini-embedding-001`:** `$0.15` / 1M input tokens (KB document vectors are cached once in `kb_embeddings.json`; `embedContent` does not return `usageMetadata`, so query embeddings are estimated at ~16 tokens per question = `$0.0024` / `₹0.22` per 1,000 questions)

$$\text{Est. Cost per 1,000 Questions (₹)} = \left(\frac{\text{Avg\_In} \times 1000}{10^6} \times 0.30 + \frac{\text{Avg\_Out} \times 1000}{10^6} \times 2.50 + \text{Est\_Embed\_USD}\right) \times 92.60$$

- **Baseline:** `(1.0516 × $0.30) + (0.04227 × $2.50) = $0.31548 + $0.10567 = $0.42115` → **`₹39.00`**
- **Optimized (`optimized.py`):** LLM `(0.22173 × $0.30) + (0.04607 × $2.50) = $0.18169` (`₹16.82`) + est. query embeddings `$0.0024` (`₹0.22`) = `$0.18409` → **`₹17.05`**

| Version | Avg input tokens | Avg output tokens | Est. cost per 1,000 questions (₹) | Avg latency (s) | Good answers (out of 15) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Baseline (`baseline.py`) | 1051.60 | 42.27 | ₹39.00 | 4.81 s | 15 / 15 |
| Mine (`optimized.py`) | 221.73 *(+~16 embed est.)* | 46.07 | ₹17.05 *(₹16.82 LLM only)* | 3.73 s | 15 / 15 |

### Key Takeaways
- **78.9% reduction in LLM input tokens** (`1051.60` → `221.73`) and **~56.3% lower estimated cost per 1,000 questions** (`₹39.00` → `₹17.05`).
- **22.5% faster average latency** (`4.81 s` → `3.73 s`), even including the per-query `embedContent` call.
- **15 / 15 good answers** verified against `eval/expected.md`, including both Hinglish questions (`Q13`, `Q14`), multi-topic discount + shipping (`Q4`), medical safety refusals (`Q9`, `Q10`), off-topic (`Q11`), angry customer (`Q12`), and unanswerable requests (`Q15`).

---

## What I Would Do Next With Another Week
1. **Skip-LLM routing:** Detect pure order-status queries and low-similarity off-topic queries (e.g., `top_scores[0] < 0.60`, which caught `"Who won the IPL?"` at `0.5553`) to return fixed support responses with `0` LLM tokens.
2. **Normalized FAQ response cache:** Cache repeated/near-identical customer questions locally so high-frequency FAQs incur zero repeat API calls.
3. **Output token bounds & automated LLM-as-judge evals:** Add concise response instructions / `maxOutputTokens` to trim output token spend, plus an automated grading script comparing outputs against `eval/expected.md`.
4. **Multi-country config support:** Parameterize KB collections, currency, shipping timelines, and languages via a country config (e.g., `IN` vs `AE`/Dubai) instead of duplicating prompt templates.


---

# Part C: Order Support Internal Tool

## Overview
Internal support dashboard inside `OrderSupportPartC/` built with **React (Vite)**, **Node.js**, **Express**, and **CSV data**:
- **Preserved starter data:** `OrderSupportPartC/data/orders_seed.csv` (4 supplied orders `DB10231`–`DB10234`) and `OrderSupportPartC/data/tickets.csv` (2 supplied tickets `T501`, `T502`).
- **Expanded dataset:** `OrderSupportPartC/scripts/generateData.js` deterministically expands `OrderSupportPartC/data/orders.csv` to **1,000 rows** while preserving the 4 supplied rows verbatim.
- **Core features:**
  - Search by **customer phone**, **order ID**, or **AWB**, displaying all orders for that customer **newest first**.
  - Open support tickets view showing the customer's **latest order**, status-based **editable suggested reply** (`packed`, `shipped`, `delivered`, `returned`), and persistent reply saving to `OrderSupportPartC/data/ticket_replies.json` (leaving `tickets.csv` untouched).
  - **Alerts** for orders `shipped` more than 7 days ago and still not delivered, and customers with `> 1` open ticket.

---

## How to Run Part C (under 5 minutes)

### 1. (Optional) Regenerate 1,000 Orders CSV
```powershell
node OrderSupportPartC/scripts/generateData.js
```

### 2. Install & Run Backend (`http://localhost:4000`)
```powershell
cd OrderSupportPartC/backend
npm install
npm test
npm start
```

### 3. Install & Run Frontend (`http://localhost:5173`)
In a second terminal from `DailyBrewAssignment/`:
```powershell
cd OrderSupportPartC/frontend
npm install
npm run dev
```
Open `http://localhost:5173` in your browser.

---

## Performance at 100,000 (1 Lakh) Orders

### Would naive CSV search still be fast?
- **No**, if scanning the CSV array linearly (`orders.filter(...)`) on every request: each search is $O(N)$ over 100,000 rows, and re-reading/parsing a ~12–15 MB CSV on every request would quickly bottleneck CPU and latency under concurrent support agents.
- **How our current backend handles 100k rows:** `dataStore.js` parses the CSV once at startup and builds **in-memory hash maps (`Map`)** for `orderById`, `orderByAwb`, and `ordersByPhone` (with each customer's orders pre-sorted newest first). Lookups are **$O(1)$** (`< 1 ms`), though startup parsing takes ~`100–200 ms`, memory holds ~`30–50 MB`, and `/api/alerts` currently scans all orders in memory ($O(N)$ per call—easily fixed by maintaining a `shipped` subset or caching alerts).

### Which data structure / database index to use at 100,000+ orders
For production scale (1 lakh+ orders and concurrent ticket updates), migrate CSV storage to **SQLite** (or PostgreSQL) with **B-tree indexes**:
1. `CREATE UNIQUE INDEX idx_orders_id ON orders(order_id);` — $O(\log N)$ lookup by order ID.
2. `CREATE INDEX idx_orders_awb ON orders(awb);` — $O(\log N)$ lookup by AWB.
3. `CREATE INDEX idx_orders_phone_date ON orders(customer_phone, created_at DESC);` — finds a customer's orders already sorted newest first without an in-memory sort.
4. `CREATE INDEX idx_orders_status_date ON orders(status, created_at);` — makes the delayed-shipments alert (`WHERE status = 'shipped' AND created_at < ?`) an index range scan instead of scanning all 100k rows.
5. `CREATE INDEX idx_tickets_status_phone ON tickets(status, customer_phone);` — makes open-ticket queries and `> 1` open-ticket `GROUP BY` checks instant.

With B-tree indexes in SQLite, queries stay under **1 ms** ($O(\log N)$) at 100,000 rows without loading the entire dataset into Node.js RAM on startup or rewriting CSV files on edits.
