// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { batch, computed, effect, nextTick, Signal } from "../reactivity/index.js";
import { For, Fragment, h, onCleanup, render } from "./index.js";
import type { Child } from "./index.js";

let root: HTMLElement;
beforeEach(() => {
  root = document.createElement("main");
});

describe("Лабораторная №3 — UI-библиотека", () => {
  it("монтирует вложенные компоненты, атрибуты, текст и Fragment", () => {
    function Frame({ title, children }: { title: string; children?: Child[] }): Child {
      return h("article", { title }, h(Fragment, null, children));
    }

    const tree = h(Frame, { title: "Заголовок" }, h("b", null, "А"), [null, 2, false]);
    expect(root.childNodes).toHaveLength(0);
    const dispose = render(tree, root);

    expect(root.innerHTML).toContain('<article title="Заголовок"><b>А</b>2</article>');
    expect(root.children).toHaveLength(1);
    dispose();
    expect(root.childNodes).toHaveLength(0);
  });

  it("реактивно меняет только нужный текст, свойства и стили", async () => {
    const name = new Signal("Анна");
    const marked = new Signal(false);
    const upper = computed(() => name.get().toUpperCase());
    const readName = vi.fn(() => upper.get());
    const readClass = vi.fn(() => (marked.get() ? "marked" : ""));
    const dispose = render(
      h(
        Fragment,
        null,
        h("span", { className: readClass }, readName),
        h("input", {
          value: () => name.get(),
          style: () => (marked.get() ? { color: "red" } : null),
        }),
      ),
      root,
    );
    const span = root.querySelector("span");
    const text = [...span!.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
    const input = root.querySelector("input");

    batch(() => {
      name.set("Борис");
      name.set("Вера");
    });
    await nextTick();
    expect(span?.textContent).toBe("ВЕРА");
    expect(text?.nodeValue).toBe("ВЕРА");
    expect([...span!.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)).toBe(text);
    expect(input?.value).toBe("Вера");
    expect(readClass).toHaveBeenCalledTimes(1);

    marked.set(true);
    await nextTick();
    expect(span?.className).toBe("marked");
    expect(input?.style.color).toBe("red");
    expect(readName).toHaveBeenCalledTimes(2);
    marked.set(false);
    await nextTick();
    expect(input?.style.color).toBe("");
    dispose();
  });

  it("связывает ввод и обработчики с сигналами и снимает события при размонтировании", async () => {
    const label = new Signal("");
    const clicked = vi.fn(() => {
      label.set("готово");
    });
    const dispose = render(
      h(
        Fragment,
        null,
        h("input", {
          onInput: (event: Event) => {
            if (event.currentTarget instanceof HTMLInputElement)
              label.set(event.currentTarget.value);
          },
        }),
        h("button", { onClick: clicked }, "OK"),
        h("p", null, () => label.get()),
      ),
      root,
    );
    const input = root.querySelector("input")!;
    const button = root.querySelector("button")!;
    input.value = "новое";
    input.dispatchEvent(new Event("input"));
    await nextTick();
    expect(root.querySelector("p")?.textContent).toBe("новое");
    button.click();
    await nextTick();
    expect(root.querySelector("p")?.textContent).toBe("готово");
    dispose();
    button.click();
    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("сохраняет узлы по ключу и очищает эффекты и обработчики удалённого компонента", async () => {
    const items = new Signal([
      { id: 1, title: "А" },
      { id: 2, title: "Б" },
    ]);
    const tick = new Signal(0);
    const observe = vi.fn();
    const cleanup = vi.fn();
    const clicked = vi.fn();
    const dispose = render(
      h(
        "section",
        null,
        For({
          each: () => items.get(),
          key: (item) => item.id,
          children: (item, index) => {
            const id = item().id;
            effect(() => {
              observe(id, tick.get());
            });
            onCleanup(() => {
              cleanup(id);
            });
            return h(
              Fragment,
              null,
              h("button", { onClick: clicked }, () => index() + ": " + item().title),
              h("hr"),
            );
          },
        }),
      ),
      root,
    );
    const [first, second] = root.querySelectorAll("button");

    items.set([
      { id: 2, title: "Б!" },
      { id: 1, title: "А" },
      { id: 3, title: "В" },
    ]);
    await nextTick();
    const list = [...root.querySelectorAll("button")];
    expect(list.map((button) => button.textContent)).toEqual(["0: Б!", "1: А", "2: В"]);
    expect(list[0]).toBe(second);
    expect(list[1]).toBe(first);
    expect(root.querySelectorAll("hr")).toHaveLength(3);

    items.set([
      { id: 2, title: "Б!" },
      { id: 3, title: "В" },
    ]);
    await nextTick();
    expect(cleanup.mock.calls).toEqual([[1]]);
    observe.mockClear();
    first?.click();
    tick.set(1);
    await nextTick();
    expect(clicked).not.toHaveBeenCalled();
    expect(observe.mock.calls).toEqual([
      [2, 1],
      [3, 1],
    ]);
    expect(root.querySelector("button")).toBe(second);
    dispose();
    dispose();
    expect(cleanup.mock.calls.flat().sort()).toEqual([1, 2, 3]);
  });

  it("освобождает ресурсы компонента при замене динамического содержимого", async () => {
    const enabled = new Signal(true);
    const source = new Signal(1);
    const watch = vi.fn();
    const clean = vi.fn();
    function Component() {
      effect(() => {
        watch(source.get());
      });
      onCleanup(clean);
      return h("i", null, "видно");
    }
    const dispose = render(() => (enabled.get() ? h(Component, null) : false), root);
    expect(watch).toHaveBeenCalledWith(1);
    expect(root.querySelector("i")).not.toBeNull();

    enabled.set(false);
    source.set(2);
    await nextTick();
    expect(clean).toHaveBeenCalledTimes(1);
    expect(watch).toHaveBeenCalledTimes(1);
    expect(root.querySelector("i")).toBeNull();
    dispose();
  });
});
