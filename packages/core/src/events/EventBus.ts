import type { SableEvent, SableEventType } from "@sable/shared";
import { now } from "@sable/shared";

export type EventHandler<T = unknown> = (event: SableEvent<T>) => void;

/**
 * The nervous system of Sable. Every subsystem emits typed events here, and
 * the UI subscribes to power the live activity/system panel. Deliberately
 * synchronous and in-process for v0.1; the interface can back onto IPC or a
 * message queue later without callers changing.
 */
export class EventBus {
  private readonly handlers = new Map<SableEventType, Set<EventHandler>>();
  private readonly anyHandlers = new Set<EventHandler>();
  private readonly ring: SableEvent[] = [];
  private readonly ringSize: number;

  constructor(ringSize = 500) {
    this.ringSize = ringSize;
  }

  on<T = unknown>(type: SableEventType, handler: EventHandler<T>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as EventHandler);
    return () => set!.delete(handler as EventHandler);
  }

  onAny(handler: EventHandler): () => void {
    this.anyHandlers.add(handler);
    return () => this.anyHandlers.delete(handler);
  }

  emit<T = unknown>(
    type: SableEventType,
    payload: T,
    traceId?: string,
  ): SableEvent<T> {
    const event: SableEvent<T> = { type, payload, timestamp: now(), traceId };
    this.record(event);
    this.dispatch(this.handlers.get(type), event);
    this.dispatch(this.anyHandlers, event);
    return event;
  }

  /** Recent events, oldest first — used to hydrate a freshly-opened panel. */
  history(): readonly SableEvent[] {
    return this.ring;
  }

  private dispatch(set: Set<EventHandler> | undefined, event: SableEvent): void {
    if (!set) return;
    for (const handler of set) {
      try {
        handler(event);
      } catch {
        // A misbehaving subscriber must never break the emitter or peers.
      }
    }
  }

  private record(event: SableEvent): void {
    this.ring.push(event);
    if (this.ring.length > this.ringSize) this.ring.shift();
  }
}
