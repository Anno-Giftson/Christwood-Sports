const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const FORBIDDEN = [
  /\bstripe\b/i,
  /razorpay/i,
  /paypal/i,
  /payment_intent/i,
  /card_number/i,
  /\bcvv\b/i
];

test("browser code does not include payment-processing integrations", () => {
  const root = path.join(__dirname, "..");
  const files = [
    path.join(root, "index.html"),
    path.join(root, "scoreboard.html"),
    ...fs.readdirSync(path.join(root, "js")).filter(name => name.endsWith(".js")).map(name => path.join(root, "js", name))
  ];
  const hits = [];
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN) {
      if (pattern.test(source)) hits.push(`${path.basename(file)}: ${pattern}`);
    }
  }
  assert.deepEqual(hits, []);
});
