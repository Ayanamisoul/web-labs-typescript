type Cleanup = () => void;
let current: Scope | undefined;

// Компонент или строка списка владеют своими эффектами, обработчиками и функциями очистки.
export class Scope {
  #cleanups: Cleanup[] = [];

  add(cleanup: Cleanup): void {
    this.#cleanups.push(cleanup);
  }

  dispose(): void {
    const errors: unknown[] = [];
    // Освобождаем ресурсы в обратном порядке регистрации даже при ошибке отдельной очистки.
    for (const cleanup of this.#cleanups.splice(0).reverse()) {
      try {
        cleanup();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) throw new AggregateError(errors, "Ошибка при освобождении ресурсов");
  }
}

export function withScope<T>(scope: Scope, create: () => T): T {
  const previous = current;
  current = scope;
  try {
    return create();
  } finally {
    current = previous;
  }
}

export function own(cleanup: Cleanup): void {
  current?.add(cleanup);
}

export function onCleanup(cleanup: Cleanup): void {
  if (!current) throw new Error("onCleanup вызывается при создании компонента или строки For");
  current.add(cleanup);
}
