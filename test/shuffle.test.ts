import test from "node:test";
import assert from "node:assert/strict";
import { shuffle } from "../client/src/shuffle.ts";

test("shuffle keeps every item, leaves the input alone, and reaches all orderings", () => {
  const input = [1, 2, 3];
  const seen = new Set();
  for (let i = 0; i < 1000; i++) {
    const out = shuffle(input);
    assert.deepEqual([...out].sort(), [1, 2, 3]);
    seen.add(out.join());
  }
  assert.deepEqual(input, [1, 2, 3]);
  assert.equal(seen.size, 6);
  assert.deepEqual(shuffle([]), []);
});
