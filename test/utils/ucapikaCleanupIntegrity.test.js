const test = require("node:test");
const assert = require("node:assert/strict");

test("Clean accepts a clear correction, punctuation and faithful numerical formatting", async () => {
  const { hasUcapikaCleanupIntegrityRisk: risk } =
    await import("../../src/utils/ucapikaCleanupIntegrity.ts");
  assert.equal(
    risk("kirim ke kak dara hari Kamis, eh Jumat jam tiga", "Kirim ke Kak Dara hari Jumat jam 3."),
    false
  );
  assert.equal(
    risk(
      "Anggarannya satu juta lima ratus ribu rupiah, bukan lima juta.",
      "Anggarannya Rp1.500.000, bukan Rp5.000.000."
    ),
    false
  );
  assert.equal(risk("Please wait twenty-one minutes.", "Please wait 21 minutes."), false);
});

test("Clean rejects changed protected details", async () => {
  const { hasUcapikaCleanupIntegrityRisk: risk } =
    await import("../../src/utils/ucapikaCleanupIntegrity.ts");
  for (const [source, cleaned, dictionary] of [
    ["Please deliver Friday.", "Please deliver Thursday."],
    ["Call https://example.org/a.", "Call https://example.org/b."],
    ["Do not send it yet.", "Send it now."],
    ["Send if approved.", "Send once available."],
    ["Send if approved.", "Send if rejected."],
    ["Send before Friday.", "Send after Friday."],
    ["Talk to Kak Dara.", "Talk to Kak Dean."],
    ["Mention AppKit.", "Mention Swift.", ["AppKit"]],
    ["Book five rooms for three days.", "Book 3 rooms for 5 days."],
    ["Finish in five days.", "Finish in five hours."],
    ["Send five and not three.", "Send not five and three."],
    ["The code is one two three.", "The code is six."],
  ]) {
    assert.equal(risk(source, cleaned, dictionary), true, source);
  }
});
