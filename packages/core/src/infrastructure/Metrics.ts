import type { EventBus } from "../events/EventBus.js";

/**
 * Lightweight runtime metrics, tallied straight off the event bus — no probes,
 * no overhead on the hot path. You can't improve what you can't see; this makes
 * Sable's own behavior (throughput, latency, tool reliability, errors)
 * observable to the owner and to Sable itself.
 */
export interface MetricsSnapshot {
  uptimeMs: number;
  turns: number;
  modelResponses: number;
  avgLatencyMs: number;
  toolCalls: number;
  toolFailures: number;
  toolSuccessRate: number; // 0..1 (1 when no tool calls yet)
  errors: number;
  factsLearned: number;
  selfChanges: number; // self-mod applied + deploys
}

export class Metrics {
  private turns = 0;
  private responses = 0;
  private latencySum = 0;
  private toolOk = 0;
  private toolFail = 0;
  private errors = 0;
  private facts = 0;
  private selfChanges = 0;
  private readonly startedAt: number;

  constructor(events: EventBus, private readonly nowFn: () => number = Date.now) {
    this.startedAt = nowFn();
    events.onAny((e) => this.record(e.type, e.payload));
  }

  private record(type: string, payload: unknown): void {
    const p = payload as { latencyMs?: number } | undefined;
    switch (type) {
      case "USER_MESSAGE": this.turns++; break;
      case "MODEL_RESPONSE": this.responses++; this.latencySum += p?.latencyMs ?? 0; break;
      case "TOOL_COMPLETED": this.toolOk++; break;
      case "TOOL_FAILED": this.toolFail++; break;
      case "ERROR": this.errors++; break;
      case "MEMORY_STORED": this.facts++; break;
      case "SELF_MOD_APPLIED":
      case "DEPLOY_APPLIED": this.selfChanges++; break;
      default: break;
    }
  }

  snapshot(): MetricsSnapshot {
    const toolCalls = this.toolOk + this.toolFail;
    return {
      uptimeMs: this.nowFn() - this.startedAt,
      turns: this.turns,
      modelResponses: this.responses,
      avgLatencyMs: this.responses ? Math.round(this.latencySum / this.responses) : 0,
      toolCalls,
      toolFailures: this.toolFail,
      toolSuccessRate: toolCalls ? this.toolOk / toolCalls : 1,
      errors: this.errors,
      factsLearned: this.facts,
      selfChanges: this.selfChanges,
    };
  }
}
