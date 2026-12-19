import { allValuesFrom, define, someValuesFrom } from "../src/index.ts";

const cafe = define({ prefix: "https://example.org/cafe#" }, (s) => {
  const Drink = s.concept("Drink", (c) => {
    c.property("ingredients", { multiple: true });
  });
  const Plant = s.concept("Plant", (c) => {
    c.disjointWith("Dairy");
  });
  const Dairy = s.concept("Dairy");

  const DairyFree = s.concept("DairyFree", (c) => {
    c.subClassOf(Drink);
    c.equivalentTo(allValuesFrom("ingredients", { notA: Dairy }));
    return {
      allergyBadge: () => "🌿 乳製品不使用",
    };
  });

  const ContainsDairy = s.concept("ContainsDairy", (c) => {
    c.subClassOf(Drink);
    c.equivalentTo(someValuesFrom("ingredients", { isA: Dairy }));
    return {
      allergenWarning: () => "⚠️ 乳製品を含みます",
    };
  });

  return { Drink, Plant, Dairy, DairyFree, ContainsDairy };
});

const { Drink, Plant, Dairy, DairyFree, ContainsDairy } = cafe.tokens;

const world = cafe.newWorld();
world.individual("oats", { type: Plant });
world.individual("milk", { type: Dairy });
const latte = world.individual("latte", { type: Drink });
latte.set("ingredients", ["oats"]);

const draft = world.reason();
const draftResult = draft.classify("latte", DairyFree);
switch (draftResult.status) {
  case "entailed":
    console.log("draft:", draftResult.value.allergyBadge());
    break;
  case "refuted":
    console.log("draft: refuted");
    break;
  case "unknown":
    console.log("draft: unknown");
    console.log(draftResult.explain());
    break;
}

// 材料がこれですべてだと確認した時点で一覧を閉じる
latte.closeProperty("ingredients");
const before = world.reason();
const beforeResult = before.classify("latte", DairyFree);
switch (beforeResult.status) {
  case "entailed":
    console.log("before:", beforeResult.value.allergyBadge());
    break;
  case "refuted":
  case "unknown":
    break;
}

// 牛乳に変更すると ContainsDairy に分類が変わる
latte.set("ingredients", ["milk"]);
const after = world.reason();
const matched = after.match("latte", [DairyFree, ContainsDairy]);
switch (matched.concept) {
  case "DairyFree":
    console.log("after:", matched.value.allergyBadge());
    break;
  case "ContainsDairy":
    console.log("after:", matched.value.allergenWarning());
    break;
  case "unknown":
    console.log("after: unknown");
    break;
  case "ambiguous":
    console.log("after: ambiguous");
    break;
}

// 変更前のスナップショットは不変のまま
console.log("before still:", before.as("latte", DairyFree)?.allergyBadge());
