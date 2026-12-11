const fs = require("fs");
const path = require("path");

const DATA_DIR = path.resolve(__dirname, "..", "data");
const SEED_PATH = path.join(DATA_DIR, "orders_seed.csv");
const OUTPUT_PATH = path.join(DATA_DIR, "orders.csv");
const TOTAL_ORDERS = 1000;

// Deterministic PRNG (Mulberry32) so generated data is reproducible.
function createRng(seed) {
  let state = seed >>> 0;
  return function next() {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(20261210);

function pick(list) {
  return list[Math.floor(rng() * list.length)];
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

const FIRST_NAMES = [
  "Aarav", "Aditi", "Ananya", "Arjun", "Bhavna", "Chirag", "Deepak", "Divya",
  "Esha", "Gaurav", "Harsh", "Isha", "Kabir", "Karan", "Kavya", "Manish",
  "Neha", "Nikhil", "Pooja", "Pranav", "Priya", "Rahul", "Riya", "Rohan",
  "Sanya", "Siddharth", "Sneha", "Tanvi", "Varun", "Vikram",
];
const LAST_INITIALS = ["A", "B", "D", "G", "J", "K", "M", "N", "P", "R", "S", "T", "V"];
const PINCODES = [
  "560034", "560001", "400050", "400001", "110017", "110001",
  "500081", "600001", "411001", "700001", "380015", "302001",
];

const PRODUCTS = [
  { items: "Cold Brew 6-pack x1", total: 540 },
  { items: "Cold Brew 6-pack x2", total: 1080 },
  { items: "Hazelnut Cold Brew 6-pack x1", total: 580 },
  { items: "Beans 250g x1", total: 399 },
  { items: "Beans 250g x2", total: 798 },
  { items: "Instant Coffee x1", total: 249 },
  { items: "Instant Coffee x2", total: 498 },
  { items: "Instant Coffee x3", total: 747 },
];

const COURIERS = [
  { name: "Delhivery", prefix: "DL" },
  { name: "BlueDart", prefix: "BD" },
  { name: "Xpressbees", prefix: "XB" },
  { name: "DTDC", prefix: "DT" },
];

// Build 300 repeat customers so searches by phone/order/AWB return multiple orders per customer.
const CUSTOMERS = Array.from({ length: 300 }, (_, i) => ({
  phone: String(9876500100 + i),
  name: `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_INITIALS[(i * 3) % LAST_INITIALS.length]}`,
  pincode: PINCODES[i % PINCODES.length],
}));

// Dates from 2026-11-10 to 2026-12-10 (31 days).
function formatTimestamp(daysOffset, hour, minute) {
  const baseMs = Date.UTC(2026, 10, 10, hour, minute, 0); // Nov 10, 2026
  const dt = new Date(baseMs + daysOffset * 86400000);
  const y = dt.getUTCFullYear();
  const m = pad2(dt.getUTCMonth() + 1);
  const d = pad2(dt.getUTCDate());
  return `${y}-${m}-${d}T${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}:00`;
}

function generateOrders() {
  const seedRaw = fs.readFileSync(SEED_PATH, "utf-8").trimEnd();
  const seedLines = seedRaw.split(/\r?\n/);
  const existingCount = seedLines.length - 1; // exclude header
  const toGenerate = TOTAL_ORDERS - existingCount;

  const rows = [...seedLines];
  let awbCounter = 883400;

  for (let i = 0; i < toGenerate; i++) {
    const orderNum = 10235 + i;
    const orderId = `DB${orderNum}`;
    const customer = pick(CUSTOMERS);
    const product = pick(PRODUCTS);

    // Weighted statuses: ~50% delivered, ~28% shipped, ~14% packed, ~8% returned
    const roll = rng();
    let status = "delivered";
    if (roll < 0.14) status = "packed";
    else if (roll < 0.42) status = "shipped";
    else if (roll < 0.50) status = "returned";

    // Packed orders tend to be recent; older shipped orders create realistic >7-day delays.
    let daysOffset;
    if (status === "packed") {
      daysOffset = 26 + Math.floor(rng() * 5); // Dec 6 - Dec 10
    } else if (status === "shipped") {
      daysOffset = Math.floor(rng() * 31); // Nov 10 - Dec 10 (mix of delayed >7d and on-time <=7d)
    } else {
      daysOffset = Math.floor(rng() * 27); // Nov 10 - Dec 6
    }

    const hour = 8 + Math.floor(rng() * 13);
    const minute = Math.floor(rng() * 60);
    const createdAt = formatTimestamp(daysOffset, hour, minute);

    let courier = "";
    let awb = "";
    if (status !== "packed") {
      const c = pick(COURIERS);
      courier = c.name;
      awbCounter += 1 + Math.floor(rng() * 7);
      awb = `${c.prefix}${awbCounter}`;
    }

    rows.push(
      `${orderId},${customer.phone},${customer.name},${createdAt},${status},${courier},${awb},${customer.pincode},"${product.items}",${product.total}`
    );
  }

  fs.writeFileSync(OUTPUT_PATH, rows.join("\n") + "\n", "utf-8");
  console.log(`Generated ${rows.length - 1} orders in ${OUTPUT_PATH} (preserved ${existingCount} seed rows).`);
}

generateOrders();
