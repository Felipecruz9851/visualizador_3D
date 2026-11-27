import { describe, expect, it } from "vitest";
import { safeReadNodeExtras } from "../three/safeExtras";

describe("safeReadNodeExtras", () => {
  it("returns {} for null, undefined, and non-plain userData", () => {
    expect(safeReadNodeExtras(null)).toEqual({});
    expect(safeReadNodeExtras(undefined)).toEqual({});
    expect(safeReadNodeExtras({})).toEqual({});
    expect(safeReadNodeExtras({ userData: null })).toEqual({});
    expect(safeReadNodeExtras({ userData: "bad" })).toEqual({});
    expect(safeReadNodeExtras({ userData: 123 })).toEqual({});
    expect(safeReadNodeExtras({ userData: [1, 2, 3] })).toEqual({});
    expect(safeReadNodeExtras({ userData: new Date() })).toEqual({});
  });

  it("returns {} for missing, null, primitive, array, or malformed JSON extras", () => {
    expect(safeReadNodeExtras({ userData: { extras: null } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: undefined } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: 42 } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: true } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: ["a", "b"] } })).toEqual(
      {},
    );
    expect(safeReadNodeExtras({ userData: { extras: "" } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: "   " } })).toEqual({});
    expect(safeReadNodeExtras({ userData: { extras: "{bad json" } })).toEqual(
      {},
    );
    expect(safeReadNodeExtras({ userData: { extras: '["arr"]' } })).toEqual(
      {},
    );
    expect(safeReadNodeExtras({ userData: { extras: '"hello"' } })).toEqual({});
  });

  it("parses valid JSON string extras and returns a shallow copy", () => {
    const res = safeReadNodeExtras({
      userData: { extras: '{"codigo":"P-01","madeira":"Freijo"}' },
    });
    expect(res).toEqual({ codigo: "P-01", madeira: "Freijo" });
  });

  it("reads plain object extras and direct GLTFLoader unpacked userData", () => {
    const objExtras = { codigo: "P-02", lote: 4 };
    const res1 = safeReadNodeExtras({ userData: { extras: objExtras } });
    expect(res1).toEqual({ codigo: "P-02", lote: 4 });
    expect(res1).not.toBe(objExtras);

    const res2 = safeReadNodeExtras({
      userData: { codigo: "P-03", obs: "Sem extras wrapper" },
    });
    expect(res2).toEqual({ codigo: "P-03", obs: "Sem extras wrapper" });
  });

  it("catches throwing getters on userData or extras without throwing", () => {
    const badObj = {
      get userData() {
        throw new Error("corrupted getter");
      },
    };
    expect(safeReadNodeExtras(badObj)).toEqual({});

    const badExtras = {
      userData: {
        get extras() {
          throw new Error("corrupted extras");
        },
      },
    };
    expect(safeReadNodeExtras(badExtras)).toEqual({});
  });
});
