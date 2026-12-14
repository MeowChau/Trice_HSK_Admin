import assert from "node:assert/strict";
import { test } from "node:test";
import {
  percentToBasisPoints,
  priceFromInput,
  saveEggDraft,
  saveSpeciesDraft,
  gachaError,
} from "../src/lib/pet-catalog.ts";

test("converts percentages exactly and rejects invalid prices", () => {
  assert.equal(percentToBasisPoints("25,01"), 2501);
  assert.equal(percentToBasisPoints("74.99"), 7499);
  assert.equal(percentToBasisPoints("100.01"), null);
  assert.equal(percentToBasisPoints("12.001"), null);
  assert.equal(priceFromInput("0"), 0);
  assert.equal(priceFromInput("0", 1), null);
  assert.equal(priceFromInput("1e3"), null);
  assert.equal(priceFromInput("1000001"), null);
});

function example() {
  const pet = { code: "dragon", enabled: true };
  const egg = {
    code: "dragon-egg",
    species: pet.code,
    tier: "common",
    enabled: true,
  };
  const common = { code: egg.code, weight: 6, quantity: 1, enabled: true };
  const shiny = { code: "shiny-egg", weight: 1, quantity: 1, enabled: true };
  return {
    species: [pet],
    eggs: [egg],
    prizes: { common: [common], rare: [], shiny: [shiny], food: [] },
    rates: { common: 9500, rare: 0, shiny: 500, food: 0 },
    starterEgg: egg.code,
    spinPrice: 360,
  };
}

test("keeps the selected egg weight and unrelated configuration when moving a prize", () => {
  const original = example();
  const updated = saveEggDraft(
    original,
    { ...original.eggs[0], tier: "rare" },
    true,
    false,
  );
  assert.deepEqual(updated.prizes.common, []);
  assert.deepEqual(updated.prizes.rare, [
    { code: "dragon-egg", weight: 6, quantity: 1, enabled: true },
  ]);
  assert.equal(updated.starterEgg, null);
  assert.equal(updated.spinPrice, 360);
  assert.equal(original.prizes.common.length, 1);
  assert.match(gachaError(updated), /Trứng thường/);
});

test("disabling a species turns off related prizes and the starter egg", () => {
  const original = example();
  const updated = saveSpeciesDraft(original, {
    ...original.species[0],
    enabled: false,
  });
  assert.equal(updated.prizes.common[0].enabled, false);
  assert.equal(updated.prizes.shiny[0].enabled, true);
  assert.equal(updated.starterEgg, null);
  assert.equal(original.prizes.common[0].enabled, true);
});
