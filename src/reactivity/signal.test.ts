import { describe, expect, it, vi } from "vitest";
import { Effect, nextTick, Signal } from "./index.js";

describe("Лабораторная №1 — сигналы", () => {
  it("читает начальное значение и заменяет его новым", () => {
    const count = new Signal(1);
    const data = new Signal({ ready: false });

    expect(count.get()).toBe(1);
    count.set(3);
    data.set({ ready: true });

    expect(count.get()).toBe(3);
    expect(data.get()).toEqual({ ready: true });
  });

  it("сразу вызывается и подписывается на все прочитанные сигналы", async () => {
    const first = new Signal("а");
    const second = new Signal("б");
    const observe = vi.fn(() => first.get() + second.get());

    new Effect(() => {
      observe();
    });
    // Первое наблюдение доступно сразу. Для последующих записей ждём очередь.
    expect(observe).toHaveReturnedWith("аб");
    first.set("в");
    await nextTick();
    expect(observe).toHaveLastReturnedWith("вб");
    second.set("г");
    await nextTick();
    expect(observe).toHaveLastReturnedWith("вг");
    expect(observe).toHaveBeenCalledTimes(3);
  });

  it("уведомляет несколько эффектов, не дублируя подписку", async () => {
    const count = new Signal(1);
    const readTwice = vi.fn(() => count.get() + count.get());
    const readOnce = vi.fn(() => count.get());

    new Effect(() => {
      readTwice();
    });
    new Effect(() => {
      readOnce();
    });
    count.set(2);
    await nextTick();
    // Запись того же значения не даёт дополнительного запуска.
    count.set(2);
    await nextTick();

    expect(readTwice).toHaveBeenCalledTimes(2);
    expect(readOnce).toHaveBeenCalledTimes(2);
  });

  it("восстанавливает внешний эффект после вложенного запуска", async () => {
    const inner = new Signal(0);
    const outer = new Signal(0);
    const unrelated = new Signal(0);
    const inside = vi.fn(() => {
      inner.get();
    });
    const innerEffect = new Effect(inside);
    const outside = vi.fn(() => {
      innerEffect.run();
      outer.get();
    });

    new Effect(outside);
    // Неотслеживаемое чтение и изменение внутреннего сигнала не перезапускают внешний эффект.
    unrelated.get();
    unrelated.set(1);
    inner.set(1);
    await nextTick();
    expect(outside).toHaveBeenCalledTimes(1);
    expect(inside).toHaveBeenCalledTimes(3);

    outer.set(1);
    await nextTick();
    expect(outside).toHaveBeenCalledTimes(2);
    expect(inside).toHaveBeenCalledTimes(4);
  });
});
