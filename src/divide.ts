/**
 * Делит два числа.
 * @param a делимое
 * @param b делитель
 * @throws {Error} если делитель равен нулю
 */
export function divide(a: number, b: number): number {
  if (b === 0) {
    throw new Error("Деление на ноль");
  }
  return a / b;
}
