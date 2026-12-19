import {
  allValuesFrom,
  complementOf,
  dataAllValuesFrom,
  dataSomeValuesFrom,
  define,
  exactCardinality,
  hasValue,
  intersectionOf,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
  type Axiom,
  type DataRangeOptions,
  type PropertyOptions,
  type PropertyScalar,
  type Schema,
  type World,
} from "../../src/index.ts";

export type Term = string | number | readonly string[] | { readonly [key: string]: number };
export type Row = readonly Term[];

type Rule = readonly [predicate: string, ...args: unknown[]];
type MutablePropertyOptions = { -readonly [K in keyof PropertyOptions]: PropertyOptions[K] };

function getOrInit<K, V>(map: Map<K, V>, key: K, init: () => V): V {
  let value = map.get(key);
  if (value === undefined) {
    value = init();
    map.set(key, value);
  }
  return value;
}

// 選択したケースの前提だけを DSL に変換する。未知の述語は無視しない。
export class WorldBuilder {
  static conceptName(name: string): string {
    return `Class_${name}`;
  }

  private readonly classes = new Map<string, Rule[]>();
  private readonly properties = new Map<string, MutablePropertyOptions>();
  private readonly types = new Map<string, string[]>();
  private readonly edges = new Map<string, { id: string; prop: string; values: PropertyScalar[] }>();
  private readonly different: [string, string][] = [];
  private readonly same: [string, string][] = [];
  private readonly negative: [string, string, PropertyScalar][] = [];
  private readonly chains: [string[], string][] = [];

  build(premise: readonly Row[]): World {
    for (const row of premise) this.register(row);
    // Keys-001/002 の owl:Thing は前提の全名前付き個体を含む。
    if (this.classes.has("AllIndividuals")) {
      for (const types of this.types.values()) types.push("AllIndividuals");
    }
    const world = this.schema().newWorld();
    for (const [id, types] of this.types) world.individual(id, { type: types });
    for (const { id, prop, values } of this.edges.values()) world.get(id).set(prop, values);
    for (const [a, b] of this.different) world.assertDifferent(a, b);
    for (const [a, b] of this.same) world.assertSame(a, b);
    for (const [id, prop, value] of this.negative) world.assertNot(id, prop, value);
    return world;
  }

  private rules(name: string): Rule[] {
    return getOrInit(this.classes, name, () => []);
  }

  private prop(name: string): MutablePropertyOptions {
    return getOrInit(this.properties, name, () => ({}));
  }

  private typesOf(id: string): string[] {
    return getOrInit(this.types, id, () => []);
  }

  private edge(id: string, prop: string): PropertyScalar[] {
    return getOrInit(this.edges, `${id}\0${prop}`, () => ({ id, prop, values: [] })).values;
  }

  private declareClass(term: string): string {
    const name = WorldBuilder.conceptName(term);
    this.rules(name);
    return name;
  }

  private register(row: Row): void {
    const [subject, predicate, object, filler, kind, qualifier] = row as [
      string,
      string,
      Term,
      Term | undefined,
      string | undefined,
      string | undefined,
    ];

    if (predicate === "owl:hasKey") {
      const owner = subject === "owl:Thing" ? "AllIndividuals" : this.declareClass(subject);
      this.rules(owner).push([predicate, [...(object as string[])]]);
      return;
    }

    if (predicate === "somePath") {
      const path = [...(object as string[])];
      for (const p of path) this.prop(p);
      this.rules(this.declareClass(subject)).push([predicate, path, this.declareClass(filler as string)]);
      return;
    }

    if (
      subject === "owl:Thing" &&
      predicate === "owl:maxCardinality" &&
      filler === 1 &&
      kind === "required"
    ) {
      this.prop(object as string).functional = true;
      return;
    }

    if (predicate === "owl:unionOf" || predicate === "owl:intersectionOf") {
      const members = (object as string[]).map((m) => this.declareClass(m));
      this.rules(this.declareClass(subject)).push([predicate, members]);
      return;
    }

    if (predicate === "owl:propertyChainAxiom") {
      const path = [...(object as string[])];
      for (const p of [...path, subject]) this.prop(p);
      this.chains.push([path, subject]);
      return;
    }

    const s = subject;
    const o = object as string;
    switch (predicate) {
      case "rdf:type":
        switch (o) {
          case "owl:TransitiveProperty":
            this.prop(s).transitive = true;
            return;
          case "owl:SymmetricProperty":
            this.prop(s).symmetric = true;
            return;
          case "owl:AsymmetricProperty":
            this.prop(s).asymmetric = true;
            return;
          case "owl:ReflexiveProperty":
            this.prop(s).reflexive = true;
            return;
          case "owl:IrreflexiveProperty":
            this.prop(s).irreflexive = true;
            return;
          case "owl:NamedIndividual":
            this.typesOf(s);
            return;
          case "owl:FunctionalProperty":
            this.prop(s).functional = true;
            return;
          case "owl:InverseFunctionalProperty":
            this.prop(s).inverseFunctional = true;
            return;
          default:
            if (o.includes(":")) throw new Error(`Unsupported rdf:type ${o}`);
            this.typesOf(s).push(this.declareClass(o));
            return;
        }
      case "owl:propertyDisjointWith": {
        const opts = this.prop(s);
        opts.disjointWith = [...((opts.disjointWith as string[] | undefined) ?? []), o];
        this.prop(o);
        return;
      }
      case "negativeObject":
      case "negativeData": {
        this.typesOf(s);
        if (predicate === "negativeObject") {
          this.typesOf(filler as string);
          this.prop(o);
        } else {
          this.prop(o).type = typeof filler === "number" ? "integer" : "string";
        }
        this.negative.push([s, o, filler as PropertyScalar]);
        return;
      }
      case "stringValue":
      case "integerValue":
        this.typesOf(s);
        this.prop(o).type = predicate === "stringValue" ? "string" : "integer";
        this.edge(s, o).push(filler as PropertyScalar);
        return;
      case "notType": {
        const negative = this.declareClass(`Complement_${o}`);
        this.rules(negative).push(["owl:complementOf", this.declareClass(o)]);
        this.typesOf(s).push(negative);
        return;
      }
      case "owl:disjointWith":
      case "rdfs:subClassOf":
      case "owl:complementOf":
        this.rules(this.declareClass(s)).push([predicate, this.declareClass(o)]);
        return;
      case "owl:differentFrom":
        this.typesOf(s);
        this.typesOf(o);
        this.different.push([s, o]);
        return;
      case "owl:sameAs":
        this.same.push([s, o]);
        return;
      case "owl:inverseOf":
        this.prop(s).inverseOf = o;
        this.prop(o);
        return;
      case "owl:equivalentProperty":
        this.addSuper(s, o);
        this.addSuper(o, s);
        return;
      case "rdfs:subPropertyOf":
        this.addSuper(s, o);
        this.prop(o);
        return;
      case "rdfs:domain":
        this.prop(s).domain = this.declareClass(o);
        return;
      case "rdfs:range":
        this.prop(s).range = this.declareClass(o);
        return;
      case "subClassOfAll":
        this.prop(o);
        this.rules(this.declareClass(s)).push([predicate, o, this.declareClass(filler as string)]);
        return;
      case "dataSomeValuesFrom":
      case "dataAllValuesFrom":
        this.prop(o).type = "integer";
        this.rules(this.declareClass(s)).push([predicate, o, filler]);
        return;
      case "owl:onProperty":
        this.prop(o);
        this.rules(this.declareClass(s)).push([predicate, o]);
        return;
      case "owl:someValuesFrom":
      case "owl:allValuesFrom":
        this.rules(this.declareClass(s)).push([predicate, this.declareClass(o)]);
        return;
      case "owl:hasValue":
        this.typesOf(o);
        this.rules(this.declareClass(s)).push([predicate, o]);
        return;
      case "owl:maxCardinality":
      case "owl:minCardinality":
      case "owl:cardinality":
      case "owl:maxQualifiedCardinality": {
        this.prop(o);
        const owner = kind === "member" ? this.declareClass(`Restriction_${s}`) : this.declareClass(s);
        if (kind === "member") this.typesOf(s).push(owner);
        this.rules(owner).push([
          predicate,
          o,
          filler,
          kind,
          qualifier === undefined ? undefined : this.declareClass(qualifier),
        ]);
        return;
      }
      case "p":
      case "q":
      case "p1":
      case "p2":
      case "hasMother":
      case "hasSister":
      case "prop":
      case "fatherOf":
      case "f":
      case "ifp":
      case "hasFather":
      case "hasChild":
      case "parentOf":
      case "marriedTo":
      case "hasSon":
      case "path":
      case "hasLeader":
        this.typesOf(s);
        this.typesOf(o);
        this.prop(predicate);
        this.edge(s, predicate).push(o);
        return;
      default:
        throw new Error(`Unsupported premise predicate ${predicate}`);
    }
  }

  private addSuper(sub: string, sup: string): void {
    const opts = this.prop(sub);
    opts.subPropertyOf = [...((opts.subPropertyOf as string[] | undefined) ?? []), sup];
  }

  private schema(): Schema {
    const { classes, properties, chains } = this;
    return define({ prefix: "urn:onto:w3c:" }, (s) => {
      for (const [path, result] of chains) s.propertyChain(path, { implies: result });
      // property の定義場所だけを用意する。個体の型や domain は追加しない。
      s.concept("Properties", (c) => {
        for (const [prop, options] of properties) c.property(prop, { multiple: true, ...options });
      });
      for (const [name, rules] of classes) {
        s.concept(name, (c) => {
          const onProperty = rules.find((r) => r[0] === "owl:onProperty")?.[1] as
            | string
            | undefined;
          const needProperty = (): string => {
            if (onProperty === undefined) throw new Error(`${name} has no owl:onProperty`);
            return onProperty;
          };
          for (const [predicate, other, filler, kind, qualifier] of rules) {
            switch (predicate) {
              case "owl:hasKey":
                c.hasKey(...(other as string[]));
                break;
              case "somePath":
                c.equivalentTo(
                  (other as string[]).reduceRight<string | Axiom>(
                    (target, p) => someValuesFrom(p, { isA: target }),
                    filler as string,
                  ) as Axiom,
                );
                break;
              case "owl:unionOf":
                c.equivalentTo(unionOf(...(other as string[])));
                break;
              case "owl:intersectionOf":
                c.equivalentTo(intersectionOf(...(other as string[])));
                break;
              case "owl:complementOf":
                c.equivalentTo(complementOf(other as string));
                break;
              case "rdfs:subClassOf":
                c.subClassOf(other as string);
                break;
              case "subClassOfAll":
                c.subClassOf(allValuesFrom(other as string, { isA: filler as string }));
                break;
              case "dataSomeValuesFrom":
                c.subClassOf(dataSomeValuesFrom(other as string, filler as DataRangeOptions));
                break;
              case "dataAllValuesFrom":
                c.subClassOf(dataAllValuesFrom(other as string, filler as DataRangeOptions));
                break;
              case "owl:disjointWith":
                c.disjointWith(other as string);
                break;
              case "owl:someValuesFrom":
                c.equivalentTo(someValuesFrom(needProperty(), { isA: other as string }));
                break;
              case "owl:allValuesFrom":
                c.equivalentTo(allValuesFrom(needProperty(), { isA: other as string }));
                break;
              case "owl:hasValue":
                c.equivalentTo(hasValue(needProperty(), other as string));
                break;
              case "owl:minCardinality":
              case "owl:maxCardinality":
              case "owl:cardinality":
              case "owl:maxQualifiedCardinality": {
                const p = other as string;
                const n = filler as number;
                const rule =
                  predicate === "owl:minCardinality"
                    ? minCardinality(p, n)
                    : predicate === "owl:maxCardinality"
                      ? maxCardinality(p, n)
                      : predicate === "owl:maxQualifiedCardinality"
                        ? maxCardinality(p, n, { isA: qualifier as string })
                        : exactCardinality(p, n);
                if (kind === "defined") c.equivalentTo(rule);
                else c.subClassOf(rule);
                break;
              }
            }
          }
        });
      }
    });
  }
}
