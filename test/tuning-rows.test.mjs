import { describe, expect, it } from "vitest";
import { TUNING_ROW_COUNT, selectById, tuningIdsOf } from "../eval/qa/tuning-rows.mjs";

const ids = Array.from({ length: TUNING_ROW_COUNT }, (_, i) => `q-${String(i).padStart(2, "0")}`);
const split = { sets: { tuning: ids, "held-out": ["secret-1"], reserve: ["secret-2"] } };

describe("tuning selection", () => {
  it("asserts the unique tuning ids and reads no other set", () => {
    expect(tuningIdsOf(split)).toHaveLength(TUNING_ROW_COUNT);
    expect(() => tuningIdsOf({ sets: { tuning: ids.slice(1) } })).toThrow(new RegExp(String(TUNING_ROW_COUNT)));
    expect(() => tuningIdsOf({ sets: { tuning: [...ids.slice(1), ids[1]] } })).toThrow(/duplicate/);
  });

  it("selects by id before reading any other field", () => {
    const poisoned = { id: "secret-1" };
    Object.defineProperty(poisoned, "verdict", {
      get() {
        throw new Error("a row outside sets.tuning was read");
      }
    });
    const list = [...ids.map((id) => ({ id })), poisoned];
    expect(selectById(list, ids, TUNING_ROW_COUNT, "run")).toHaveLength(TUNING_ROW_COUNT);
    expect(() => selectById(list, ids, 50, "run")).toThrow(/expected 50/);
  });
});
