// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { nextTick } from "../reactivity/index.js";
import { mountTodo } from "./todo.js";

let root: HTMLElement;
let dispose: () => void;
beforeEach(() => {
  root = document.createElement("main");
  document.body.append(root);
  dispose = mountTodo(root);
});
afterEach(() => {
  dispose();
  root.remove();
});

function input(selector: string, value: string): void {
  const field = root.querySelector<HTMLInputElement>(selector)!;
  field.value = value;
  // Событие синхронизирует поле DOM с сигналом черновика.
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function button(name: string, parent: ParentNode = root): HTMLButtonElement {
  return [...parent.querySelectorAll("button")].find((item) => item.textContent === name)!;
}

function tasks(): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(".task")];
}

function stats(): string[] {
  return [...root.querySelectorAll("dd")].map((item) => item.textContent);
}

async function add(text: string): Promise<void> {
  input("#new-task", text);
  button("Добавить").click();
  await nextTick();
}

describe("To-Do", () => {
  it("стартует пустым, отклоняет пробелы, добавляет несколько задач", async () => {
    expect(tasks()).toHaveLength(0);
    expect(stats()).toEqual(["0", "0", "0"]);
    expect(root.querySelector(".empty")?.hasAttribute("hidden")).toBe(false);
    await add("   ");
    expect(tasks()).toHaveLength(0);
    expect(root.querySelector("#add-error")?.hasAttribute("hidden")).toBe(false);

    await add("  Купить чай  ");
    input("#new-task", "Проверить почту");
    // Enter в текстовом поле приводит к submit той же формы.
    root.querySelector<HTMLFormElement>(".add-form")!.requestSubmit();
    await nextTick();
    expect(tasks().map((row) => row.querySelector(".task-text")?.textContent)).toEqual([
      "Купить чай",
      "Проверить почту",
    ]);
    expect(stats()).toEqual(["2", "2", "0"]);
    expect(root.querySelector<HTMLInputElement>("#new-task")?.value).toBe("");
  });

  it("переключает статус в обе стороны и фильтрует без удаления задач", async () => {
    await add("Сделать чай");
    await add("Проверить почту");
    const [tea, mail] = tasks();
    const checkbox = tea!.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    checkbox.click();
    await nextTick();
    expect(tea?.classList.contains("task--done")).toBe(true);
    // Переключение первой задачи сохраняет ссылку на DOM второй задачи.
    expect(tasks()[1]).toBe(mail);
    expect(stats()).toEqual(["2", "1", "1"]);

    button("Выполненные").click();
    await nextTick();
    expect(tasks()).toEqual([tea]);
    button("Активные").click();
    await nextTick();
    expect(tasks()).toHaveLength(1);
    expect(tasks()[0]?.textContent).toContain("Проверить почту");
    button("Все").click();
    await nextTick();
    tasks()[0]!.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    await nextTick();
    expect(tasks()[0]?.classList.contains("task--done")).toBe(false);
    expect(stats()).toEqual(["2", "2", "0"]);
  });

  it("редактирует, удаляет одну задачу и очищает только выполненные", async () => {
    await add("А");
    await add("Б");
    await add("В");
    const [first, second, third] = tasks();

    button("Изменить", second).click();
    await nextTick();
    input(".task:nth-of-type(2) .edit-input", "   ");
    button("Сохранить", second).click();
    await nextTick();
    expect(second?.querySelector(".edit-error")?.hasAttribute("hidden")).toBe(false);
    input(".task:nth-of-type(2) .edit-input", "Новый текст");
    button("Сохранить", second).click();
    await nextTick();
    expect(second?.querySelector(".task-text")?.textContent).toBe("Новый текст");
    // Сравниваем прежние элементы списка после редактирования по ссылкам.
    expect(tasks()).toEqual([first, second, third]);

    button("Удалить", third).click();
    first!.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    await nextTick();
    button("Удалить выполненные").click();
    await nextTick();
    expect(tasks()).toEqual([second]);
    expect(stats()).toEqual(["1", "1", "0"]);
  });
});
