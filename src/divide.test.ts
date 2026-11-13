import { describe, expect, it } from "vitest";
import { divide } from "./divide.js";

describe("divide", () => {
  it("делит два положительных числа", () => {
    expect(divide(10, 2)).toBe(5);
  });

  it("делит отрицательное число на положительное", () => {
    expect(divide(-9, 3)).toBe(-3);
  });

  it("делит положительное число на отрицательное", () => {
    expect(divide(9, -3)).toBe(-3);
  });

  it("делит два отрицательных числа", () => {
    expect(divide(-8, -4)).toBe(2);
  });

  it("возвращает дробный результат при делении с остатком", () => {
    expect(divide(7, 2)).toBe(3.5);
  });

  it("возвращает 0 при делении нуля", () => {
    expect(divide(0, 5)).toBe(0);
  });

  it("бросает ошибку при делении на ноль", () => {
    expect(() => divide(5, 0)).toThrow("Деление на ноль");
  });
});
