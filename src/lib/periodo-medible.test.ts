import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { periodoMedible } from "./periodo-medible";

describe("periodoMedible", () => {
  it("recorta al primer registro y a ahora", () => {
    assert.deepEqual(periodoMedible(0, 100, 80, 30), { inicio: 30, fin: 80 });
  });
  it("deja el período como está si hay datos y ya pasó", () => {
    assert.deepEqual(periodoMedible(10, 20, 80, 5), { inicio: 10, fin: 20 });
    assert.deepEqual(periodoMedible(10, 20, 80), { inicio: 10, fin: 20 });
  });
});
