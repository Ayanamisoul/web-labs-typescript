import { batch, computed, nextTick, Signal } from "../reactivity/index.js";
import { For, h, render } from "../ui/index.js";
import type { Accessor } from "../ui/index.js";

interface Task {
  id: number;
  text: string;
  done: boolean;
}

const filters = [
  { value: "all", label: "Все", empty: "Задач пока нет." },
  { value: "active", label: "Активные", empty: "Нет активных задач." },
  { value: "done", label: "Выполненные", empty: "Нет выполненных задач." },
] as const;
type Filter = (typeof filters)[number];

interface RowProps {
  task: Accessor<Task>;
  toggle: () => void;
  rename: (text: string) => void;
  remove: () => void;
}

function readInput(event: Event): string {
  return (event.currentTarget as HTMLInputElement).value;
}

function focusRowControl(event: Event, selector: string): void {
  const row = (event.currentTarget as HTMLElement).closest("li");
  // Переводим фокус после того, как привязка hidden покажет нужный элемент.
  void nextTick().then(() => row?.querySelector<HTMLElement>(selector)?.focus());
}

function TaskRow({ task, toggle, rename, remove }: RowProps) {
  // Черновик живёт в строке. Исходный текст меняется только при сохранении.
  const editing = new Signal(false);
  const draft = new Signal("");
  const invalid = new Signal(false);
  const editId = "edit-task-" + task().id;
  const errorId = editId + "-error";

  function closeEditor(event: Event): void {
    editing.set(false);
    focusRowControl(event, ".edit-toggle");
  }

  return h(
    "li",
    { className: () => (task().done ? "task task--done" : "task") },
    h(
      "div",
      { className: "task-line", hidden: () => editing.get() },
      h(
        "label",
        { className: "task-label" },
        h("input", { type: "checkbox", checked: () => task().done, onChange: toggle }),
        h("span", { className: "task-text" }, () => task().text),
      ),
      h(
        "div",
        { className: "task-actions" },
        h(
          "button",
          {
            className: "quiet edit-toggle",
            type: "button",
            onClick: (event: Event) => {
              batch(() => {
                draft.set(task().text);
                invalid.set(false);
                editing.set(true);
              });
              focusRowControl(event, ".edit-input");
            },
          },
          "Изменить",
        ),
        h("button", { className: "quiet danger", type: "button", onClick: remove }, "Удалить"),
      ),
    ),
    h(
      "form",
      {
        className: "edit-form",
        hidden: () => !editing.get(),
        onSubmit: (event: Event) => {
          event.preventDefault();
          const text = draft.get().trim();
          if (!text) {
            invalid.set(true);
            focusRowControl(event, ".edit-input");
            return;
          }
          rename(text);
          closeEditor(event);
        },
        onKeyDown: (event: KeyboardEvent) => {
          // Escape закрывает редактор и возвращает фокус на кнопку «Изменить».
          if (event.key !== "Escape") return;
          event.preventDefault();
          closeEditor(event);
        },
      },
      h("label", { htmlFor: editId }, "Текст задачи"),
      h(
        "div",
        { className: "edit-controls" },
        h("input", {
          id: editId,
          type: "text",
          className: "edit-input",
          value: () => draft.get(),
          "aria-invalid": () => invalid.get(),
          "aria-describedby": errorId,
          onInput: (event: Event) => {
            draft.set(readInput(event));
            invalid.set(false);
          },
        }),
        h("button", { className: "primary", type: "submit" }, "Сохранить"),
        h("button", { className: "quiet", type: "button", onClick: closeEditor }, "Отмена"),
      ),
      h(
        "p",
        { id: errorId, className: "error edit-error", hidden: () => !invalid.get(), role: "alert" },
        "Введите текст задачи.",
      ),
    ),
  );
}

function TaskStats({ read }: { read: Accessor<{ total: number; active: number; done: number }> }) {
  return h(
    "dl",
    { className: "stats", "aria-live": "polite", "aria-label": "Статистика задач" },
    h(
      "div",
      null,
      h("dt", null, "Всего"),
      h("dd", null, () => read().total),
    ),
    h(
      "div",
      null,
      h("dt", null, "Активные"),
      h("dd", null, () => read().active),
    ),
    h(
      "div",
      null,
      h("dt", null, "Выполненные"),
      h("dd", null, () => read().done),
    ),
  );
}

function Todo() {
  const tasks = new Signal<Task[]>([]);
  const filter = new Signal<Filter>(filters[0]);
  const draft = new Signal("");
  const invalid = new Signal(false);
  let nextId = 1;

  // Видимый список зависит от фильтра, а счётчики считаются по всем задачам.
  const visible = computed(() => {
    const allTasks = tasks.get();
    const { value } = filter.get();
    return value === "all" ? allTasks : allTasks.filter((task) => task.done === (value === "done"));
  });
  const stats = computed(() => {
    const allTasks = tasks.get();
    const done = allTasks.filter((task) => task.done).length;
    return { total: allTasks.length, active: allTasks.length - done, done };
  });

  function changeTask(id: number, update: (task: Task) => Task): void {
    // Меняем ссылку на массив, оставляя прежние объекты у остальных строк.
    tasks.set(tasks.get().map((task) => (task.id === id ? update(task) : task)));
  }

  return h(
    "div",
    { className: "todo" },
    h(
      "header",
      { className: "intro" },
      h("h1", null, "Список дел"),
      h(TaskStats, { read: () => stats.get() }),
    ),
    h(
      "section",
      { className: "workspace", "aria-label": "Управление задачами" },
      h(
        "form",
        {
          className: "add-form",
          onSubmit: (event: Event) => {
            // Кнопка добавления и Enter отправляют одну и ту же форму.
            event.preventDefault();
            const text = draft.get().trim();
            if (!text) {
              invalid.set(true);
              return;
            }
            // Список, значение поля и ошибка обновляются в рамках одной отправки формы.
            batch(() => {
              tasks.set([...tasks.get(), { id: nextId++, text, done: false }]);
              draft.set("");
              invalid.set(false);
            });
          },
        },
        h("label", { htmlFor: "new-task" }, "Новая задача"),
        h(
          "div",
          { className: "add-controls" },
          h("input", {
            id: "new-task",
            type: "text",
            placeholder: "Что нужно сделать?",
            autocomplete: "off",
            value: () => draft.get(),
            "aria-invalid": () => invalid.get(),
            "aria-describedby": "add-error",
            onInput: (event: Event) => {
              draft.set(readInput(event));
              invalid.set(false);
            },
          }),
          h("button", { className: "primary", type: "submit" }, "Добавить"),
        ),
        h(
          "p",
          { id: "add-error", className: "error", hidden: () => !invalid.get(), role: "alert" },
          "Введите текст задачи.",
        ),
      ),
      h(
        "div",
        { className: "toolbar" },
        h(
          "div",
          { className: "filters", role: "group", "aria-label": "Фильтр задач" },
          filters.map((option) =>
            h(
              "button",
              {
                className: "filter",
                type: "button",
                "aria-pressed": () => filter.get() === option,
                onClick: () => filter.set(option),
              },
              option.label,
            ),
          ),
        ),
        h(
          "button",
          {
            className: "quiet clear",
            type: "button",
            disabled: () => stats.get().done === 0,
            onClick: () => tasks.set(tasks.get().filter((task) => !task.done)),
          },
          "Удалить выполненные",
        ),
      ),
      h(
        "p",
        { className: "empty", hidden: () => visible.get().length > 0, role: "status" },
        () => filter.get().empty,
      ),
      h(
        "ul",
        { className: "task-list", "aria-label": "Задачи" },
        For({
          each: () => visible.get(),
          // Идентификатор устойчив при фильтрации и редактировании, в отличие от индекса.
          key: (task) => task.id,
          children: (task) => {
            const id = task().id;
            return h(TaskRow, {
              task,
              toggle: () => changeTask(id, (item) => ({ ...item, done: !item.done })),
              rename: (text: string) => changeTask(id, (item) => ({ ...item, text })),
              remove: () => tasks.set(tasks.get().filter((item) => item.id !== id)),
            });
          },
        }),
      ),
    ),
  );
}

export function mountTodo(container: HTMLElement): () => void {
  return render(h(Todo, null), container);
}
