import { effect } from "../reactivity/index.js";
import type { Scope } from "../reactivity/scope.js";

const domProperties = new Set([
  "checked",
  "disabled",
  "hidden",
  "multiple",
  "readOnly",
  "required",
  "selected",
  "tabIndex",
  "value",
]);

function setStyle(element: HTMLElement, value: unknown): void {
  element.style.cssText = typeof value === "string" ? value : "";
  if (typeof value !== "object" || value === null) return;
  for (const [name, entry] of Object.entries(value)) {
    if (entry == null) continue;
    const property = name.startsWith("--")
      ? name
      : name.replace(/[A-Z]/g, (letter) => "-" + letter.toLowerCase());
    element.style.setProperty(property, String(entry));
  }
}

function applyProp(element: HTMLElement, name: string, value: unknown): void {
  if (name === "style") {
    setStyle(element, value);
    return;
  }
  if (domProperties.has(name) && name in element) {
    // Свойства value и checked отражают текущее состояние элемента в браузере.
    const current: unknown = Reflect.get(element, name);
    const next =
      name === "value" ? String(value ?? "") : (value ?? (name === "tabIndex" ? -1 : false));
    if (!Object.is(current, next)) Reflect.set(element, name, next);
    return;
  }

  const attribute = name === "className" ? "class" : name === "htmlFor" ? "for" : name;
  if (attribute.startsWith("aria-") || attribute.startsWith("data-")) {
    if (value == null) element.removeAttribute(attribute);
    else element.setAttribute(attribute, String(value));
  } else if (value == null || value === false) {
    element.removeAttribute(attribute);
  } else {
    element.setAttribute(attribute, value === true ? "" : String(value));
  }
}

export function bindProps(
  element: HTMLElement,
  props: Record<string, unknown>,
  scope: Scope,
): void {
  for (const [name, value] of Object.entries(props)) {
    if (/^on/i.test(name)) {
      // Обработчик вызывается браузером при событии. Остальные функции читаются внутри эффекта.
      if (value == null) continue;
      if (typeof value !== "function")
        throw new TypeError("Обработчик события должен быть функцией");
      const eventName = name.slice(2).toLowerCase();
      const listener = (event: Event) => {
        value(event);
      };
      element.addEventListener(eventName, listener);
      scope.add(() => element.removeEventListener(eventName, listener));
    } else if (typeof value === "function") {
      scope.add(effect(() => applyProp(element, name, value())));
    } else {
      applyProp(element, name, value);
    }
  }
}
