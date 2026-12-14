import { EventEmitter } from "node:events";
import type { RunEvent, RunId } from "@testmania/core";

export class RunEventBus {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(200);
  }

  publish(event: RunEvent): void {
    this.emitter.emit(`run:${event.runId}`, event);
  }

  subscribe(runId: RunId, listener: (event: RunEvent) => void): () => void {
    const channel = `run:${runId}`;
    this.emitter.on(channel, listener);
    return () => {
      this.emitter.off(channel, listener);
    };
  }
}
