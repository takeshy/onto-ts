export { generateHTML, generateWebComponent, type GenerateHTMLOptions, type GenerateWebComponentOptions, type DecisionDetail } from "./generate-html.ts";
export { checkOntologyRevision, type RevisionOptions } from "./revision.ts";
export { renderDecisionReport, type DecisionReportOptions } from "./decision-report.ts";
export { compileDecisionTable, type DecisionTable, type DecisionStatus, type DecisionRow, type DecisionCell, type TableIssue } from "./decision-table.ts";
export {
  Annotation,
  AnnotationStore,
  type AnnotationKind,
} from "./annotation.ts";
export {
  AllValuesFrom,
  AllValuesFromNot,
  ComplementOf,
  DataRange,
  DataValuesFrom,
  HasValue,
  IntersectionOf,
  ParentAxiom,
  SomeValuesFrom,
  UnionOf,
  allValuesFrom,
  complementOf,
  dataAllValuesFrom,
  dataSomeValuesFrom,
  hasValue,
  intersectionOf,
  someValuesFrom,
  unionOf,
  type DataRangeOptions,
} from "./axioms.ts";
export {
  DataCardinality,
  ExactCardinality,
  MaxCardinality,
  MinCardinality,
  dataExactCardinality,
  dataMaxCardinality,
  dataMinCardinality,
  exactCardinality,
  maxCardinality,
  minCardinality,
  type CardinalityOptions,
  type CardinalityQualifier,
  type DataCardinalityMode,
} from "./cardinality.ts";
export { calculate, derive, type Calculations, type CalculationStep, type Formulas, type Calculation, type Expression, type Rounding } from "./calculation.ts";
export { composeOntologies, type OntologyModule } from "./modules.ts";
export { DecisionForm, DecisionSession, formSubjects, createMapping, type FieldMapping, type FormGroup, type FormAnswers, type FormField, type FormOptions, type SessionData } from "./decision-form.ts";
export { aggregate, type AggregateOperation, type AggregateRange, type AggregateOptions, type AggregateResult } from "./aggregate.ts";
export { generateTypes } from "./generate-types.ts";
export { createChecker, type CheckInput, type CheckResult, type CheckerOptions } from "./checker.ts";
export { generateModule, type GenerateModuleOptions, type GeneratedModule, type SkippedTest } from "./generate-module.ts";
export { questions, answerQuestion, type Question, type QuestionOptions } from "./questions.ts";
export { SchemaTimeline, schemaTimeline, type SchemaPeriod } from "./schema-timeline.ts";
export { auditSnapshot, replayAudit, type AuditOptions, type AuditRecord } from "./audit.ts";
export { ConceptMeta } from "./concept.ts";
export {
  Conflict,
  InconsistencyError,
  MethodConflictError,
  ProjectionError,
  SpecFailure,
  StaleWorldError,
} from "./conflict.ts";
export {
  Contract,
  contract,
  type ContractBuilder,
  type ContractCheck,
  type ContractItemBuilder,
  type ContractViolation,
} from "./contract.ts";
export {
  counterfactuals, type Counterfactual, type CounterfactualReport, type CounterfactualOptions,
  type CounterfactualInput, type CounterfactualChange,
} from "./counterfactuals.ts";
export { SnapshotDiff, type IndividualDiff } from "./diff.ts";
export type { LanguageOptions } from "./language.ts";
export { Evidence, type EvidenceJSON, type EvidenceKind } from "./evidence.ts";
export {
  FactDiff,
  UNSET,
  type FactCitationChange,
  type FactDiffApplyOptions,
  type RecordFactChange,
} from "./fact-diff.ts";
export { FactSources, type SourceInfo } from "./fact-sources.ts";
export { IdentityGraph } from "./identity.ts";
export {
  MergeResult,
  mergeWorlds,
  type MergeChoice,
  type MergeConflict,
  type MergeOptions,
} from "./merge.ts";
export { assertName } from "./name.ts";
export { NegativeRelations } from "./negative-relations.ts";
export { Preview, runWhatIf } from "./preview.ts";
export { MethodResolution, ProjectedIndividual } from "./projected-individual.ts";
export {
  Property,
  type PropertyOptions,
  type PropertyScalar,
  type PropertyType,
  type PropertyValue,
} from "./property.ts";
export { Record, type RecordSnapshotData, type SourceOption } from "./record.ts";
export {
  RepairRecheck,
  RepairReport,
  findRepairs,
  findRepairsFor,
  type RepairApplyOptions,
  type RepairCandidate,
  type RepairDiagnostics,
  type RepairEdit,
  type RepairOptions,
} from "./repairs.ts";
export {
  Fragment,
  Schema,
  SchemaBuilder,
  define,
  fragment,
  type ConceptBuilder,
  type DefineOptions,
  type RuleOptions,
  type SourceInfo as RuleSource,
  type VocabularyBuilder,
} from "./schema.ts";
export {
  SCHEMA_JSON_FORMAT,
  SchemaJSONError,
  axiomToJSON,
  schemaFromJSON,
  schemaToJSON,
  type AnnotationJSON,
  type AxiomJSON,
  type ConceptJSON,
  type FillerJSON,
  type PropertyJSON,
  type SchemaJSON,
  type SchemaJSONIssue,
  type SourceJSON,
  type TermJSON,
  type VocabularyJSON,
} from "./schema-json.ts";
export { factsJSONSchema } from "./facts-json-schema.ts";
export { SCHEMA_JSON_SCHEMA } from "./schema-json-schema.ts";
export { schemaToJSONLD, type OntologyJSONLD } from "./jsonld.ts";
export { schemaFromJSONLD } from "./jsonld-reader.ts";
export { FactsJSONError, worldFromFacts, type FactsJSON, type IndividualFactsJSON } from "./facts-json.ts";
export { collectCitations, type Citation } from "./citations.ts";
export {
  individualReport,
  missingFacts,
  type ConceptReport,
  type FactNeed,
  type FactNeedKind,
  type MissingFactsOptions,
  type IndividualReport,
  type ReportOptions,
} from "./report.ts";
export { lintSchema, type LintCode, type LintIssue } from "./lint.ts";
export {
  ONTOLOGY_DOCUMENT_PATH,
  ONTOLOGY_DOCUMENT_TYPE,
  evaluateFacts,
  evaluateOntologyTest,
  extractOntologyFacts,
  extractOntologyTests,
  extractOntologyJSON,
  ontologyDocument,
  updateOntologyDocument,
  summarizeOntology,
  validateOntology,
  type EvaluateOptions,
  type EvaluationResult,
  type OntologyCheck,
  type OntologyTestJSON,
  type OntologySummary,
  type OntologyValidation,
} from "./okf.ts";
export { generateCombinationTests, type CombinationOptions } from "./suite-analysis.ts";
export { createSuiteRunner, compareOntologySuites, evaluateOntologySuite, generateBoundaryTests, type OntologySuiteResult, type SuiteOptions, type ComparisonOptions } from "./test-suite.ts";
export { SchemaDiff, SchemaPreview, SemanticDiff } from "./schema-diff.ts";
export {
  Snapshot,
  type ClassificationResult,
  type ClassificationStatus,
  type FactReference,
  type MatchResult,
  type ProofSet,
} from "./snapshot.ts";
export {
  executeSparql,
  snapshotToRdfGraph,
  type RdfTriple,
  type SparqlBinding,
} from "./sparql.ts";
export {
  spec,
  type ScenarioBuilder,
  type SpecBuilder,
  type SpecResult,
} from "./spec.ts";
export {
  loadWorld,
  saveWorld,
  worldFromJSON,
  worldToJSON,
  type SerializedWorldDocument,
} from "./storage.ts";
export { Taxonomy, type RedundantAxiom } from "./taxonomy.ts";
export {
  Timeline,
  type TimePoint,
  type TimeSpanOptions,
  type TimelineDiffEvent,
  type TimelineFact,
  type TimelineInterval,
  type TimelineValidationResult,
} from "./timeline.ts";
export {
  TransactionResult,
  runTransaction,
  type TransactionOptions,
} from "./transaction.ts";
export {
  schemaToTurtle,
  snapshotToTurtle,
  taxonomyToMermaid,
  timelineToTurtle,
  worldFromTurtle,
  worldToTurtle,
} from "./turtle.ts";
export type {
  AnyMethod,
  Axiom,
  ConceptRef,
  ConceptToken,
  Consequence,
  IndividualLike,
  IndividualRef,
  MethodMap,
} from "./types.ts";
export {
  ValidationProfile,
  profile,
  type ConceptRuleBuilder,
  type ProfileBuilder,
  type ValidationRule,
  type ValidationViolation,
} from "./validation.ts";
export {
  Term,
  Vocabulary,
  type TermBuilder,
  type TermLink,
  type TermLinkKind,
  type TermOptions,
} from "./vocabulary.ts";
export { World, type IndividualOptions, type ReasonOptions } from "./world.ts";
export { schemaToMermaid, snapshotToMermaid, type MermaidOptions } from "./mermaid.ts";
