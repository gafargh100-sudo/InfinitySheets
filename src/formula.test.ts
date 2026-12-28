import { describe, expect, it } from "vitest";
import { evaluateCell } from "./formula";

describe("formula engine", () => {
  it("calculates arithmetic with order of operations", () => {
    expect(evaluateCell("C1", { C1: "=2+3*4" })).toBe("14");
  });
  it("resolves cell references", () => {
    expect(evaluateCell("B1", { A1: "12", B1: "=A1/3" })).toBe("4");
  });
  it("calculates SUM ranges", () => {
    expect(evaluateCell("B4", { A1: "2", A2: "3", A3: "5", B4: "=SUM(A1:A3)" })).toBe("10");
  });
  it("detects division by zero", () => {
    expect(evaluateCell("A1", { A1: "=4/0" })).toBe("#DIV/0!");
  });
  it("detects circular references", () => {
    expect(evaluateCell("A1", { A1: "=B1", B1: "=A1" })).toBe("#CIRCULAR!");
  });
});