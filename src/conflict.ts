import type { LanguageOptions, Localized } from "./language.ts";
import { Evidence, type EvidenceJSON } from "./evidence.ts";

export class Conflict {
  readonly evidence: Evidence;

  constructor(evidence: Evidence) {
    this.evidence = evidence;
    Object.freeze(this);
  }

  static build(
    kind: string,
    subject: string,
    message: string | Localized<string>,
    premises: readonly Evidence[],
  ): Conflict {
    return new Conflict(new Evidence("conflict", subject, kind, message, premises));
  }

  get kind(): string {
    return this.evidence.predicate;
  }

  get subject(): string {
    return this.evidence.subject;
  }

  get message(): string {
    return String(this.evidence.object);
  }

  toText(options: LanguageOptions = {}): string {
    return this.evidence.toText(options);
  }

  toMermaid(options: LanguageOptions = {}): string {
    return this.evidence.toMermaid(options);
  }

  toJSON(options: LanguageOptions = {}): {
    readonly kind: string;
    readonly subject: string;
    readonly message: string;
    readonly evidence: EvidenceJSON;
  } {
    return {
      kind: this.kind,
      subject: this.subject,
      message: this.evidence.label(options),
      evidence: this.evidence.toJSON(options),
    };
  }
}

export class InconsistencyError extends Error {
  readonly conflicts: readonly Conflict[];

  constructor(conflicts: readonly Conflict[], message?: string) {
    const msg =
      message ??
      (conflicts.length > 0
        ? conflicts.map((c) => c.message).join("\n")
        : "不整合が検出されました。");
    super(msg);
    this.name = "InconsistencyError";
    this.conflicts = Object.freeze([...conflicts]);
  }
}

export class MethodConflictError extends Error {
  readonly conflicts: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;

  constructor(
    conflicts: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>,
  ) {
    const lines: string[] = [];
    for (const [id, methods] of Object.entries(conflicts)) {
      for (const [method, types] of Object.entries(methods)) {
        lines.push(`:${id} の ${method} が ${types.map((t) => `:${t}`).join("、")} で競合しています。`);
      }
    }
    super(lines.join("\n"));
    this.name = "MethodConflictError";
    this.conflicts = conflicts;
  }
}

export class ProjectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProjectionError";
  }
}

export class StaleWorldError extends Error {
  constructor(message = "編集開始後に World の明示事実が変更されました。") {
    super(message);
    this.name = "StaleWorldError";
  }
}

export class SpecFailure extends Error {
  readonly failures: readonly string[];

  constructor(failures: readonly string[]) {
    super(failures.join("\n"));
    this.name = "SpecFailure";
    this.failures = Object.freeze([...failures]);
  }
}
