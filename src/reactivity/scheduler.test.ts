import { describe, expect, it, vi } from "vitest";
import { batch, computed, effect, nextTick, Signal } from "./index.js";

describe("Лабораторная №2 — реактивное ядро", () => {
  it("переключает условные зависимости эффекта", async () => {
    const showFirst = new Signal(true);
    const first = new Signal("а");
    const second = new Signal("б");
    const read = vi.fn();
    const stop = effect(() => {
      read(showFirst.get() ? first.get() : second.get());
    });

    // second изменится, но эффект прочитает его только после переключения условия.
    second.set("в");
    await nextTick();
    showFirst.set(false);
    await nextTick();
    first.set("г");
    await nextTick();
    second.set("д");
    await nextTick();

    expect(read.mock.calls).toEqual([["а"], ["в"], ["д"]]);
    stop();
  });

  it("освобождает ресурс перед следующим вызовом и при остановке", async () => {
    const source = new Signal(1);
    const events: string[] = [];
    const stop = effect(() => {
      const value = source.get();
      events.push("start " + value);
      return () => {
        events.push("stop " + value);
      };
    });

    source.set(2);
    await nextTick();
    // Эффект уже в очереди после set(3). stop должен снять его до обработки микрозадачи.
    source.set(3);
    stop();
    stop();
    await nextTick();

    expect(events).toEqual(["start 1", "stop 1", "start 2", "stop 2"]);
  });

  it("считает лениво, кэширует результат и обновляет цепочку без устаревших значений", async () => {
    const price = new Signal(2);
    const quantity = new Signal(3);
    const multiply = vi.fn(() => price.get() * quantity.get());
    const total = computed(multiply);
    const taxed = computed(() => total.get() + 1);
    const observe = vi.fn();

    // Первый get проходит по всей цепочке, а повторный возвращает кэш.
    expect(multiply).not.toHaveBeenCalled();
    expect(taxed.get()).toBe(7);
    expect(taxed.get()).toBe(7);
    expect(multiply).toHaveBeenCalledTimes(1);
    const stop = effect(() => {
      observe(price.get(), taxed.get());
    });

    price.set(5);
    quantity.set(4);
    expect(multiply).toHaveBeenCalledTimes(1);
    await nextTick();
    // Эффект получает новую цену вместе с актуальным итогом всей цепочки.
    expect(observe.mock.calls).toEqual([
      [2, 7],
      [5, 21],
    ]);
    expect(multiply).toHaveBeenCalledTimes(2);
    stop();
  });

  it("отписывает computed от устаревших зависимостей", () => {
    const enabled = new Signal(true);
    const number = new Signal(5);
    const calculate = vi.fn(() => (enabled.get() ? number.get() : 0));
    const value = computed(calculate);

    expect(value.get()).toBe(5);
    enabled.set(false);
    expect(value.get()).toBe(0);
    // После смены ветки запись в number больше не инвалидирует кэш.
    number.set(10);
    expect(value.get()).toBe(0);
    expect(calculate).toHaveBeenCalledTimes(2);
  });

  it("выполняет пакет один раз после синхронного кода и дожидается каскада", async () => {
    const x = new Signal(1);
    const y = new Signal(1);
    const sum = new Signal(0);
    const values: number[] = [];
    // Первый эффект пишет сумму, поэтому внутри flush появится ещё один ожидающий эффект.
    const stopSum = effect(() => {
      sum.set(x.get() + y.get());
    });
    const stopObserve = effect(() => {
      values.push(sum.get());
    });

    const completed = batch(() => {
      x.set(2);
      batch(() => {
        y.set(4);
      });
      x.set(3);
      expect(values).toEqual([2]);
      // Вызов внутри batch тоже должен дождаться всей цепочки.
      return nextTick().then(() => values.slice());
    });

    expect(values).toEqual([2]);
    await expect(completed).resolves.toEqual([2, 7]);
    stopSum();
    stopObserve();
  });
});
