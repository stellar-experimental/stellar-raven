import { describe, expect, it } from "vitest";
import {
  AmendError,
  CHECK_LINES,
  moveToTuning,
} from "../eval/qa/split-amend.mjs";

const pad = (i) => String(i).padStart(3, "0");
const ids = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}-${pad(i)}`);

const failure = (fn) => {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error("expected a failure");
};

describe("moveToTuning", () => {
  const countsBefore = { tuning: 80, heldOut: 118, reserve: 49 };
  const moveTuning = ids("syn-t", countsBefore.tuning);
  const moveHeld = ids("syn-h", countsBefore.heldOut);
  const moveReserve = ids("syn-r", countsBefore.reserve);
  const moveCaseIds = [...moveTuning, ...moveHeld, ...moveReserve];
  const note = "a fixed test note";
  const base = () => ({
    schema: "qa-split-v1",
    amended: "earlier note",
    sets: { tuning: [...moveTuning], heldOut: [...moveHeld], reserve: [...moveReserve] },
  });
  const move = (overrides = {}) =>
    moveToTuning({
      split: base(),
      movedId: moveHeld[3],
      allowedFrom: ["heldOut", "reserve"],
      countsBefore,
      caseIds: moveCaseIds,
      note,
      ...overrides,
    });

  it("moves a held-out id to tuning and appends the note", () => {
    const { split, counts } = move();
    expect(counts).toEqual({ tuning: 81, heldOut: 117, reserve: 49 });
    expect(split.sets.tuning).toEqual([...moveTuning, moveHeld[3]]);
    expect(split.sets.heldOut).toEqual(moveHeld.filter((id) => id !== moveHeld[3]));
    expect(split.sets.reserve).toEqual(moveReserve);
    expect(split.amended).toBe(`earlier note; ${note}`);
  });

  it("starts an empty amended string without a leading separator", () => {
    expect(move({ split: { ...base(), amended: "" } }).split.amended).toBe(note);
  });

  it("moves a reserve id to tuning", () => {
    const { split, counts } = move({ movedId: moveReserve[9] });
    expect(counts).toEqual({ tuning: 81, heldOut: 118, reserve: 48 });
    expect(split.sets.tuning.at(-1)).toBe(moveReserve[9]);
    expect(split.sets.reserve).toEqual(moveReserve.filter((id) => id !== moveReserve[9]));
    expect(split.sets.heldOut).toEqual(moveHeld);
  });

  it("leaves the input split untouched", () => {
    const input = base();
    const frozen = JSON.stringify(input);
    move({ split: input });
    expect(JSON.stringify(input)).toBe(frozen);
  });

  it.each([
    ["an id already in tuning", { movedId: moveTuning[0] }],
    ["an id that is absent", { movedId: "syn-absent" }],
    ["a source set that is not allowed", { allowedFrom: ["heldOut"], movedId: moveReserve[0] }],
  ])("fails moveNotAllowed for %s", (_label, overrides) => {
    const error = failure(() => move(overrides));
    expect(error).toBeInstanceOf(AmendError);
    expect(error.check).toBe("moveNotAllowed");
    expect(error.message).toBe(CHECK_LINES.moveNotAllowed);
    expect(error.message).not.toContain(String(overrides.movedId));
  });

  it("fails the partition check, before the id check, when the id is in two sets", () => {
    const split = base();
    split.sets.reserve = [...moveReserve.slice(1), moveHeld[3]];
    expect(failure(() => move({ split })).check).toBe("partition");
  });

  it("fails moveNotAllowed for an empty allowed list", () => {
    expect(failure(() => move({ allowedFrom: [] })).check).toBe("moveNotAllowed");
  });

  it("fails notACase for an id that is not a case", () => {
    const error = failure(() => move({ caseIds: moveCaseIds.filter((id) => id !== moveHeld[3]) }));
    expect(error.check).toBe("notACase");
    expect(error.message).toBe(CHECK_LINES.notACase);
  });

  it.each([
    ["splitShape", { split: { sets: { tuning: [], heldOut: [] }, amended: "" } }],
    ["moveCountsBefore", { countsBefore: { tuning: 79, heldOut: 119, reserve: 49 } }],
    ["partition", { split: { ...base(), sets: { tuning: [...moveTuning.slice(1), moveHeld[0]], heldOut: moveHeld, reserve: moveReserve } } }],
  ])("fails the %s check before it looks for the id", (check, overrides) => {
    const error = failure(() => move({ movedId: "syn-absent", ...overrides }));
    expect(error.check).toBe(check);
    expect(error.message).toBe(CHECK_LINES[check]);
  });
});
