const test = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("../data/dyntaxa-search.json");
const nordic = require("../data/nordictraits-v1.json");

test("Dyntaxa species remain searchable without a trait record", () => {
  const fibbla = catalog.taxa["231815"];
  assert.equal(fibbla.sv, "nubbfibbla");
  assert.ok(catalog.redlist["231815"].category);
  assert.ok(fibbla.assessment);
  assert.equal(catalog.taxa["2175"].sv, "hårnervmossa");
});

test("trait lookups resolve to data and distinguish conflicting taxon identities", () => {
  assert.ok(catalog.taxa["106"].synonyms.includes("Arum alpinum"));
  assert.equal(catalog.mapping["106"].species, "Arum cylindraceum");
  assert.notEqual(catalog.mapping["264448"]?.species, "Alkekengi officinarum");
  for (const [id, match] of Object.entries(catalog.mapping)) {
    assert.ok(catalog.taxa[id]);
    assert.ok((catalog.species[match.species] || nordic.species[match.species])?.values);
  }
});
