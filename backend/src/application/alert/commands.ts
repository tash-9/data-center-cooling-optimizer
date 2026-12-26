import { ThresholdRepository } from "../../data_access/interfaces";
import { RecommendationDecision, Thresholds, validateThresholds } from "../../domain/models";
import { RecommendationService } from "../recommendation/service";

export interface Command {
  execute(): void;
  undo(): void;
}

export class UpdateThresholdCommand implements Command {
  private previous: Thresholds | null = null;

  constructor(
    private readonly thresholds: ThresholdRepository,
    private readonly next: Thresholds,
  ) {}

  execute(): void {
    validateThresholds(this.next);
    this.previous = this.thresholds.get();
    this.thresholds.save(this.next);
  }

  undo(): void {
    if (!this.previous) throw new Error("command has not been executed");
    this.thresholds.save(this.previous);
  }
}

export class RecordRecommendationDecisionCommand implements Command {
  result: RecommendationDecision | null = null;

  constructor(
    private readonly recommendations: RecommendationService,
    private readonly readingId: string,
    private readonly nodeId: string,
    private readonly decision: "accepted" | "declined",
    private readonly username: string,
  ) {}

  execute(): void {
    this.result = this.recommendations.decide(this.readingId, this.nodeId, this.decision, this.username);
  }

  undo(): void {
    throw new Error("recommendation decisions cannot be undone");
  }
}

export class CommandInvoker {
  private readonly history: Command[] = [];
  readonly audit: string[] = [];

  run(command: Command, label = "threshold-update"): void {
    command.execute();
    if (command instanceof UpdateThresholdCommand) this.history.push(command);
    this.audit.push(label);
  }

  undoLast(): void {
    const command = this.history.pop();
    if (!command) throw new Error("nothing to undo");
    command.undo();
    this.audit.push("threshold-undo");
  }
}
