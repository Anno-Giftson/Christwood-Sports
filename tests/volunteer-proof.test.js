const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../js/volunteer-proof.js"), "utf8");
const context = vm.createContext({ console, TextEncoder, Intl, Date, Number, String, Math });
vm.runInContext(`${source}\n;globalThis.__proof = globalThis.VolunteerProof;`, context);
const proof = context.__proof;

test("volunteer proof is a valid PDF with the school header and volunteer details", () => {
  const bytes = proof.buildVolunteerProofPdf({
    volunteerName: "Jane Doe",
    volunteerEmail: "jane@example.com",
    totalHours: 12.5,
    issuedBy: "Athletics Office",
    issuedAt: new Date("2026-12-18T12:00:00Z"),
    rows: [
      { eventDate: "2026-12-01", eventTitle: "Gate duty", role: "Gate", hours: 4 },
      { eventDate: "2026-12-08", eventTitle: "Snack table", role: "Concessions", hours: 8.5 }
    ]
  });
  const text = Buffer.from(bytes).toString("latin1");
  assert.match(text, /^%PDF-1\.4/);
  assert.match(text, /CHRISTWOOD SCHOOL/);
  assert.match(text, /VOLUNTEER SERVICE VERIFICATION/);
  assert.match(text, /Jane Doe/);
  assert.match(text, /jane@example\.com/);
  assert.match(text, /12\.5/);
  assert.match(text, /Gate duty/);
  assert.match(text, /Snack table/);
  assert.match(text, /\/Type \/Catalog/);
  assert.match(text, /xref/);
  assert.match(text, /%%EOF/);
});

test("PDF text escapes parentheses and backslashes", () => {
  assert.equal(proof.pdfText("A (B) \\ C"), "A \\(B\\) \\\\ C");
});

test("hours are formatted without trailing zeroes", () => {
  assert.equal(proof.formatHours(12), "12");
  assert.equal(proof.formatHours(12.5), "12.5");
  assert.equal(proof.formatHours(12.25), "12.25");
});

test("PDF filename is safe for downloads", () => {
  assert.equal(proof.pdfFileName({ volunteerName: "Jane Doe / Gate" }), "christwood-volunteer-proof-jane-doe-gate.pdf");
});
