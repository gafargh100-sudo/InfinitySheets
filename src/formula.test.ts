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
  it("supports ABS, ROUND and PRODUCT functions", () => {
    expect(evaluateCell("A1", { A1: "=ABS(-8)" })).toBe("8");
    expect(evaluateCell("A1", { A1: "=ROUND(3.14159,2)" })).toBe("3.14");
    expect(evaluateCell("A1", { A1: "=PRODUCT(2,3,4)" })).toBe("24");
  });
  it("supports advanced math functions", () => {
    expect(evaluateCell("A1", { A1: "=SQRT(81)" })).toBe("9");
    expect(evaluateCell("A1", { A1: "=POWER(2,5)" })).toBe("32");
    expect(evaluateCell("A1", { A1: "=MOD(17,5)" })).toBe("2");
    expect(evaluateCell("A1", { A1: "=INT(-2.3)" })).toBe("-3");
    expect(evaluateCell("A1", { A1: "=SIGN(-12)" })).toBe("-1");
    expect(evaluateCell("A1", { A1: "=PI()" })).toBe(String(Number(Math.PI.toFixed(10))));
    expect(evaluateCell("A1", { A1: "=EXP(0)" })).toBe("1");
    expect(evaluateCell("A1", { A1: "=LN(1)" })).toBe("0");
    expect(evaluateCell("A1", { A1: "=LOG10(1000)" })).toBe("3");
  });
  it("returns numeric and argument errors for invalid math", () => {
    expect(evaluateCell("A1", { A1: "=SQRT(-1)" })).toBe("#NUM!");
    expect(evaluateCell("A1", { A1: "=MOD(4,0)" })).toBe("#DIV/0!");
    expect(evaluateCell("A1", { A1: "=POWER(2,9999)" })).toBe("#NUM!");
  });
  it("supports median, directed rounding and multiples", () => {
    expect(evaluateCell("A1", { A1: "=MEDIAN(9,1,5,3)" })).toBe("4");
    expect(evaluateCell("A1", { A1: "=ROUNDUP(2.341,2)" })).toBe("2.35");
    expect(evaluateCell("A1", { A1: "=ROUNDUP(-2.341,2)" })).toBe("-2.35");
    expect(evaluateCell("A1", { A1: "=ROUNDDOWN(2.349,2)" })).toBe("2.34");
    expect(evaluateCell("A1", { A1: "=CEILING(13,5)" })).toBe("15");
    expect(evaluateCell("A1", { A1: "=FLOOR(13,5)" })).toBe("10");
  });
  it("locks ULTRA PLUS statistical functions on the Free plan", () => {
    expect(evaluateCell("A1", { A1: "=COUNT(B1:B3)" })).toBe("#PREMIUM!");
    expect(evaluateCell("A1", { A1: "=STDEV(2,4,6)" })).toBe("#PREMIUM!");
  });
  it("unlocks the ULTRA PLUS statistical formula pack only with verified access", () => {
    const options = { ultraPlus: true };
    expect(evaluateCell("A1", { A1: "=COUNT(B1:B3)", B1: "2", B2: "4", B3: "6" }, new Set(), options)).toBe("3");
    expect(evaluateCell("A1", { A1: "=SUMSQ(2,3)" }, new Set(), options)).toBe("13");
    expect(evaluateCell("A1", { A1: "=STDEV(2,4,6)" }, new Set(), options)).toBe("2");
    expect(evaluateCell("A1", { A1: "=VARP(2,4,6)" }, new Set(), options)).toBe("2.6666666667");
    expect(evaluateCell("A1", { A1: "=LARGE(2,9,5,2)" }, new Set(), options)).toBe("5");
    expect(evaluateCell("A1", { A1: "=SMALL(2,9,5,1)" }, new Set(), options)).toBe("2");
    expect(evaluateCell("A1", { A1: "=GEOMEAN(4,16)" }, new Set(), options)).toBe("8");
    expect(evaluateCell("A1", { A1: "=HARMEAN(2,4)" }, new Set(), options)).toBe("2.6666666667");
  });
  it("detects division by zero", () => {
    expect(evaluateCell("A1", { A1: "=4/0" })).toBe("#DIV/0!");
  });
  it("detects circular references", () => {
    expect(evaluateCell("A1", { A1: "=B1", B1: "=A1" })).toBe("#CIRCULAR!");
  });
});