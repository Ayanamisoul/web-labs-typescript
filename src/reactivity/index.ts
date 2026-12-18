export class Signal<T> {
  #effects = new Set<Effect>();
  #value: T;

  constructor(value: T) {
    this.#value = value;
  }

  get(): T {
    Effect.track(this.#effects);
    return this.#value;
  }

  set(value: T): void {
    if (Object.is(value, this.#value)) return;
    this.#value = value;
    // Effects rebuild their subscriptions while running.
    for (const effect of Array.from(this.#effects)) effect.run();
  }
}

export class Effect {
  static #current: Effect | undefined;
  #dependencies = new Set<Set<Effect>>();

  constructor(private readonly callback: () => void) {
    this.run();
  }

  static track(source: Set<Effect>): void {
    const effect = Effect.#current;
    if (!effect) return;
    source.add(effect);
    effect.#dependencies.add(source);
  }

  run(): void {
    for (const source of this.#dependencies) source.delete(this);
    this.#dependencies.clear();

    const previousEffect = Effect.#current;
    Effect.#current = this;
    try {
      this.callback();
    } finally {
      Effect.#current = previousEffect;
    }
  }
}
