import { own } from "./scope.js";

type Cleanup = () => void;
type Dependency = Set<Observer>;

// Наблюдатель связывает эффект или computed с источниками, прочитанными во время вычисления.
class Observer {
  static current: Observer | undefined;
  #dependencies = new Set<Dependency>();

  constructor(readonly notify: () => void) {}

  static track(source: Dependency): void {
    const observer = Observer.current;
    if (!observer) return;
    // Источник хранит подписчика, а подписчик хранит источники для последующей отписки.
    source.add(observer);
    observer.#dependencies.add(source);
  }

  collect<T>(read: () => T): T {
    // При смене ветки условия новый запуск соберёт только актуальные зависимости.
    this.clear();
    const previous = Observer.current;
    Observer.current = this;
    try {
      return read();
    } finally {
      // Вложенное вычисление возвращает управление внешнему наблюдателю даже при ошибке.
      Observer.current = previous;
    }
  }

  clear(): void {
    for (const source of this.#dependencies) source.delete(this);
    this.#dependencies.clear();
  }
}

function notifyObservers(source: Dependency): void {
  // Снимок позволяет обходить подписчиков, даже если состав набора изменится при уведомлении.
  for (const observer of Array.from(source)) observer.notify();
}

// Временно отключает сбор зависимостей для монтажа DOM и вызова функций очистки.
export function untrack<T>(read: () => T): T {
  const previous = Observer.current;
  Observer.current = undefined;
  try {
    return read();
  } finally {
    Observer.current = previous;
  }
}

export class Signal<T> {
  #observers: Dependency = new Set();
  #value: T;

  constructor(value: T) {
    this.#value = value;
  }

  get(): T {
    // Вне эффекта или computed текущего наблюдателя нет, поэтому чтение ничего не подписывает.
    Observer.track(this.#observers);
    return this.#value;
  }

  set(value: T): void {
    // Для объектов сравниваются ссылки. Чтобы сообщить об изменении, передайте новый объект.
    if (Object.is(value, this.#value)) return;
    this.#value = value;
    notifyObservers(this.#observers);
  }
}

// Set хранит один экземпляр каждого ожидающего эффекта.
const pending = new Set<Effect>();
const resolved = Promise.resolve();
let scheduled: Promise<void> | undefined;
let batchDepth = 0;

function flush(): void {
  // Счётчик ограничивает цепочки, в которых эффекты бесконечно запускают друг друга.
  const runs = new Map<Effect, number>();
  const errors: unknown[] = [];
  try {
    for (const job of pending) {
      // Удаляем эффект из очереди перед запуском. Новое изменение может снова поставить его в очередь.
      pending.delete(job);
      const count = (runs.get(job) ?? 0) + 1;
      runs.set(job, count);
      try {
        if (count > 100) throw new Error("Циклическое обновление эффектов");
        job.run();
      } catch (error) {
        errors.push(error);
      }
    }
  } finally {
    // Следующее изменение сможет запланировать новую обработку даже после ошибки эффекта.
    scheduled = undefined;
  }
  if (errors.length > 0) throw new AggregateError(errors, "Ошибка реактивного эффекта");
}

function scheduleFlush(): Promise<void> {
  // Все записи в текущем синхронном коде используют одну запланированную микрозадачу.
  return (scheduled ??= resolved.then(flush));
}

export function batch<T>(update: () => T): T {
  batchDepth++;
  try {
    return update();
  } finally {
    batchDepth--;
    // Вложенные пакеты передают планирование самому внешнему batch.
    if (batchDepth === 0 && pending.size > 0) void scheduleFlush();
  }
}

export function nextTick(): Promise<void> {
  // Во время batch очередь уже может быть заполнена, а микрозадача ещё не назначена.
  if (pending.size > 0) return scheduleFlush();
  return scheduled ?? resolved;
}

export class Effect {
  #active = true;
  #running = false;
  #cleanup: Cleanup | void = undefined;
  #observer = new Observer(() => {
    // Запись из текущего эффекта не ставит этот же эффект в очередь во время его выполнения.
    if (!this.#active || this.#running) return;
    pending.add(this);
    if (batchDepth === 0) void scheduleFlush();
  });

  constructor(private readonly callback: () => Cleanup | void) {
    // Первый вызов синхронный. Последующие уведомления проходят через планировщик.
    try {
      this.run();
    } catch (error) {
      this.stop();
      throw error;
    }
    own(() => this.stop());
  }

  run(): void {
    if (!this.#active || this.#running) return;
    // Ручной вызов обрабатывает и уже ожидающее обновление.
    pending.delete(this);
    this.#running = true;
    try {
      this.#observer.clear();
      this.#clean();
      if (this.#active) this.#cleanup = this.#observer.collect(this.callback);
    } finally {
      this.#running = false;
      // Callback мог остановить свой эффект и успеть прочитать сигнал или вернуть очистку.
      if (!this.#active) {
        this.#observer.clear();
        this.#clean();
      }
    }
  }

  stop(): void {
    if (!this.#active) return;
    this.#active = false;
    // Уже запланированный эффект также пропускается после остановки.
    pending.delete(this);
    this.#observer.clear();
    this.#clean();
  }

  #clean(): void {
    const cleanup = this.#cleanup;
    // Снимаем ссылку перед вызовом, чтобы ту же очистку нельзя было выполнить повторно.
    this.#cleanup = undefined;
    if (cleanup) untrack(cleanup);
  }
}

export function effect(callback: () => Cleanup | void): Cleanup {
  const reaction = new Effect(callback);
  return () => reaction.stop();
}

// Обёртка отличает отсутствие кэша от результата undefined и хранит ошибку до инвалидации.
type Cached<T> = { value: T } | { error: unknown };

export class Computed<T> {
  #observers: Dependency = new Set();
  #cache: Cached<T> | undefined;
  #disposed = false;
  #evaluating = false;
  #observer = new Observer(() => {
    if (!this.#cache) return;
    // Сброс кэша сразу доходит до зависимых computed. Пересчёт произойдёт при чтении.
    this.#cache = undefined;
    notifyObservers(this.#observers);
  });

  constructor(private readonly calculate: () => T) {
    own(() => {
      this.#disposed = true;
      this.#observer.clear();
      this.#observers.clear();
      this.#cache = undefined;
    });
  }

  get(): T {
    if (this.#disposed) return untrack(this.calculate);
    if (this.#evaluating) throw new Error("Циклическая зависимость computed");
    // Для внешнего эффекта computed — источник. Свои входы он собирает отдельно.
    Observer.track(this.#observers);
    if (!this.#cache) {
      this.#evaluating = true;
      try {
        this.#cache = { value: this.#observer.collect(this.calculate) };
      } catch (error) {
        this.#cache = { error };
      } finally {
        this.#evaluating = false;
      }
    }
    if ("error" in this.#cache) throw this.#cache.error;
    return this.#cache.value;
  }
}

export function computed<T>(calculate: () => T): Computed<T> {
  return new Computed(calculate);
}
