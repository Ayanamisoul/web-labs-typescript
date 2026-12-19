import { effect, Signal, untrack } from "../reactivity/index.js";
import { Scope, withScope } from "../reactivity/scope.js";

import { bindProps } from "./props.js";

export { onCleanup } from "../reactivity/scope.js";

export const Fragment = Symbol("Fragment");
// Функция откладывает чтение до запуска эффекта, который обслуживает привязку.
export type Accessor<T> = () => T;
export type Child =
  | VNode
  | string
  | number
  | boolean
  | null
  | undefined
  | (() => Child)
  | readonly Child[];
export type Component<P extends object = object> = (props: P & { children?: Child[] }) => Child;

type Parent = HTMLElement | DocumentFragment;
type Group = { kind: "fragment"; children: Child[] };
type ElementNode = {
  kind: "element";
  tag: string;
  props: Record<string, unknown>;
  children: Child[];
};
type ComponentNode = { kind: "component"; create: () => Child };
type ListNode = { kind: "list"; mount: (region: Region, scope: Scope) => void };
export type VNode = Group | ElementNode | ComponentNode | ListNode;

export function h<P extends object>(
  type: Component<P>,
  props: NoInfer<P>,
  ...children: Child[]
): VNode;
export function h(type: Component, props?: null, ...children: Child[]): VNode;
export function h(
  type: string | typeof Fragment,
  props?: Record<string, unknown> | null,
  ...children: Child[]
): VNode;
export function h(
  type: string | typeof Fragment | Component<never>,
  props: object | null = null,
  ...children: Child[]
): VNode {
  // Компонент будет вызван при монтировании. Здесь только сохраняем описание дерева.
  if (type === Fragment) return { kind: "fragment", children };
  if (typeof type === "string") {
    return { kind: "element", tag: type, props: { ...props }, children };
  }
  return { kind: "component", create: () => (type as Component)({ ...props, children }) };
}

// Два DOM-комментария отмечают границы участка без дополнительного HTML-контейнера.
class Region {
  #start: Comment;
  #end: Comment;

  constructor(
    readonly parent: Parent,
    before: Node | null,
  ) {
    this.#start = parent.ownerDocument.createComment("");
    this.#end = parent.ownerDocument.createComment("");
    parent.insertBefore(this.#start, before);
    parent.insertBefore(this.#end, before);
  }

  get start(): Node {
    return this.#start;
  }

  get end(): Node {
    return this.#end;
  }

  clear(): void {
    while (this.#start.nextSibling && this.#start.nextSibling !== this.#end) {
      this.#start.nextSibling.remove();
    }
  }

  remove(): void {
    this.clear();
    this.#start.remove();
    this.#end.remove();
  }

  moveBefore(anchor: Node): void {
    if (this.#end.nextSibling === anchor) return;
    // Переносим весь диапазон строки вместе с границами и существующими узлами.
    const fragment = this.parent.ownerDocument.createDocumentFragment();
    for (let node: ChildNode | null = this.#start; node;) {
      const next: ChildNode | null = node.nextSibling;
      fragment.append(node);
      if (node === this.#end) break;
      node = next;
    }
    this.parent.insertBefore(fragment, anchor);
  }
}

function disposeRegion(region: Region, scope: Scope): void {
  try {
    untrack(() => scope.dispose());
  } finally {
    // Узлы удаляются, даже если одна из пользовательских функций очистки выбросит ошибку.
    region.remove();
  }
}

function mountAccessor(read: Accessor<Child>, region: Region, scope: Scope): void {
  let current: Child;
  let text: Text | undefined;
  let content = new Scope();
  scope.add(() => content.dispose());
  scope.add(
    effect(() => {
      const child = read();
      // Эффект подписывается на чтения в read. Вложенные привязки собирают зависимости отдельно.
      untrack(() => {
        if (Object.is(child, current)) return;
        current = child;
        // Пока содержимое остаётся текстом, обновляем тот же узел.
        if (text && (typeof child === "string" || typeof child === "number")) {
          text.data = String(child);
          return;
        }
        content.dispose();
        region.clear();
        content = new Scope();
        text = undefined;
        if (typeof child === "string" || typeof child === "number") {
          text = region.parent.ownerDocument.createTextNode(String(child));
          region.parent.insertBefore(text, region.end);
        } else {
          mount(child, region.parent, region.end, content);
        }
      });
    }),
  );
}

function isChildren(value: Child): value is readonly Child[] {
  return Array.isArray(value);
}

function mount(child: Child, parent: Parent, before: Node | null, scope: Scope): void {
  if (child == null || typeof child === "boolean") return;
  if (typeof child === "string" || typeof child === "number") {
    parent.insertBefore(parent.ownerDocument.createTextNode(String(child)), before);
    return;
  }
  if (typeof child === "function") {
    mountAccessor(child, new Region(parent, before), scope);
    return;
  }
  if (isChildren(child) || child.kind === "fragment") {
    for (const item of isChildren(child) ? child : child.children)
      mount(item, parent, before, scope);
    return;
  }
  if (child.kind === "component") {
    // Родитель владеет временем жизни компонента, а тот владеет своими ресурсами.
    const componentScope = new Scope();
    scope.add(() => componentScope.dispose());
    const tree = withScope(componentScope, child.create);
    mount(tree, parent, before, componentScope);
    return;
  }
  if (child.kind === "list") {
    child.mount(new Region(parent, before), scope);
    return;
  }
  const element = parent.ownerDocument.createElement(child.tag);
  // Сначала монтируем потомков, чтобы привязка value могла найти уже готовые option внутри select.
  mount(child.children, element, null, scope);
  bindProps(element, child.props, scope);
  parent.insertBefore(element, before);
}

export function render(tree: Child, container: Parent): () => void {
  // Каждый вызов отслеживает только свой участок DOM и может снять его отдельно.
  const region = new Region(container, null);
  const scope = new Scope();
  try {
    untrack(() => mount(tree, container, region.end, scope));
  } catch (error) {
    disposeRegion(region, scope);
    throw error;
  }
  return () => disposeRegion(region, scope);
}

interface ForProps<T> {
  each: Accessor<readonly T[]>;
  key: (item: T) => PropertyKey;
  children: (item: Accessor<T>, index: Accessor<number>) => Child;
}

interface Row<T> {
  item: Signal<T>;
  index: Signal<number>;
  region: Region;
  scope: Scope;
}

export function For<T>({ each, key, children }: ForProps<T>): VNode {
  return {
    kind: "list",
    mount(region, scope) {
      const rows = new Map<PropertyKey, Row<T>>();
      scope.add(() => {
        const rowScope = new Scope();
        for (const row of rows.values()) rowScope.add(() => disposeRegion(row.region, row.scope));
        rows.clear();
        rowScope.dispose();
      });
      scope.add(
        effect(() => {
          const items = each().map((item, index) => ({ item, index, key: key(item) }));
          const keys = new Set(items.map((entry) => entry.key));
          // Проверяем ключи до изменений DOM, чтобы дубликат не привязал две записи к одной строке.
          if (keys.size !== items.length) throw new Error("For требует уникальных ключей");

          // Очередь списка зависит от each и key. Чтения внутри строки принадлежат её привязкам.
          untrack(() => {
            for (const [rowKey, row] of rows) {
              if (keys.has(rowKey)) continue;
              rows.delete(rowKey);
              disposeRegion(row.region, row.scope);
            }

            // Идём справа налево. Границы уже размещённой строки дают точку вставки для предыдущей.
            let anchor = region.end;
            for (const entry of items.reverse()) {
              let row = rows.get(entry.key);
              if (row) {
                // Тот же ключ сохраняет компонент и его DOM. Сигналы передают новые данные и индекс.
                row.item.set(entry.item);
                row.index.set(entry.index);
                row.region.moveBefore(anchor);
              } else {
                const rowScope = new Scope();
                const rowRegion = new Region(region.parent, anchor);
                const item = new Signal(entry.item);
                const index = new Signal(entry.index);
                try {
                  const tree = withScope(rowScope, () =>
                    children(
                      () => item.get(),
                      () => index.get(),
                    ),
                  );
                  mount(tree, region.parent, rowRegion.end, rowScope);
                } catch (error) {
                  disposeRegion(rowRegion, rowScope);
                  throw error;
                }
                row = { item, index, region: rowRegion, scope: rowScope };
                rows.set(entry.key, row);
              }
              anchor = row.region.start;
            }
          });
        }),
      );
    },
  };
}
