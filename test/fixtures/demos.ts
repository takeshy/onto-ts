// Ruby 版 Onto の examples/*.rb のスキーマと初期 World を移したもの。
import {
  allValuesFrom,
  complementOf,
  define,
  exactCardinality,
  hasValue,
  maxCardinality,
  minCardinality,
  someValuesFrom,
  unionOf,
  type World,
} from "../../src/index.ts";

// examples/party_set.rb
export const PartySet = define({ prefix: "https://example.org/party#" }, (s) => {
  s.concept("Order", (c) => {
    c.property("items", { multiple: true });
    c.property("extras", { subPropertyOf: "items", multiple: true });
    c.property("buyer", { functional: true, inverseOf: "orders" });
    c.property("orders");
  });
  s.concept("Drink", (c) => c.disjointWith("Cake"));
  s.concept("Cake");
  s.concept("NeedsExtra", (c) => c.subClassOf(minCardinality("extras", 1)));
  s.concept("NeedsTwo", (c) => c.subClassOf(minCardinality("extras", 2)));
  s.concept("NeedsDrinks", (c) => c.subClassOf(minCardinality("items", 2, { isA: "Drink" })));
  s.concept("NeedsCake", (c) => c.subClassOf(someValuesFrom("items", { isA: "Cake" })));
  s.concept("Small", (c) => c.subClassOf(maxCardinality("items", 2)));
  s.concept("PartySet", (c) => {
    c.subClassOf("NeedsDrinks");
    c.subClassOf("NeedsCake");
  });
  s.concept("LargeOrder", (c) => {
    c.equivalentTo(minCardinality("items", 3));
    return { shipping: () => "free" };
  });
  s.concept("BoughtOrder", (c) => c.equivalentTo(hasValue("orders", "order")));
});

// examples/menu_bounds.rb
export const MenuBounds = define({ prefix: "https://example.org/menu-bounds#" }, (s) => {
  s.concept("Order", (c) => c.property("items", { multiple: true }));
  s.concept("Drink", (c) => {
    c.disjointWith("Cake");
    return { serve: () => "pour" };
  });
  s.concept("Cake");
  s.concept("Cup", (c) => {
    c.disjointWith("Drink");
    c.disjointWith("Cake");
  });
  s.concept("TwoDrinks", (c) => c.subClassOf(minCardinality("items", 2, { isA: "Drink" })));
  s.concept("WithCake", (c) => c.subClassOf(someValuesFrom("items", { isA: "Cake" })));
  s.concept("MaxTwo", (c) => c.subClassOf(maxCardinality("items", 2)));
  s.concept("MaxThree", (c) => c.subClassOf(maxCardinality("items", 3)));
  s.concept("MinThree", (c) => c.subClassOf(minCardinality("items", 3)));
  s.concept("MenuOnly", (c) => c.subClassOf(allValuesFrom("items", { isA: unionOf("Drink", "Cake") })));
  s.concept("OneCake", (c) => c.subClassOf(maxCardinality("items", 1, { isA: "Cake" })));
  s.concept("OneDrink", (c) => c.subClassOf(maxCardinality("items", 1, { isA: "Drink" })));
  s.concept("OnlyDrinks", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Drink" })));
  s.concept("NoCakes", (c) => c.equivalentTo(allValuesFrom("items", { notA: "Cake" })));
  s.concept("LimitedCake", (c) => c.equivalentTo(maxCardinality("items", 1, { isA: "Cake" })));
  s.concept("Pair", (c) => c.equivalentTo(minCardinality("items", 2, { isA: "Drink" })));
  s.concept("OnlyMenu", (c) => c.equivalentTo(allValuesFrom("items", { isA: unionOf("Drink", "Cake") })));
});

// examples/bundles.rb
export const Bundles = define({ prefix: "https://example.org/bundles#" }, (s) => {
  s.concept("Order", (c) => c.property("sets", { multiple: true }));
  s.concept("Bundle", (c) => c.property("contents", { multiple: true, domain: "Bundle" }));
  s.concept("Drink", (c) => c.disjointWith("Snack"));
  s.concept("Snack");
  s.concept("GroupOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(someValuesFrom("sets", { isA: minCardinality("contents", 2, { isA: "Drink" }) }));
    return { group_offer: () => "飲み物が2杯以上のセットあり" };
  });
  s.concept("PairOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(someValuesFrom("sets", { isA: exactCardinality("contents", 2, { isA: "Drink" }) }));
    return { pair_offer: () => "飲み物がちょうど2杯のセットあり" };
  });
  s.concept("SmallOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(allValuesFrom("sets", { isA: maxCardinality("contents", 2, { isA: "Drink" }) }));
    return { small_menu: () => "どのセットも飲み物は2杯まで" };
  });
});

export function bundlesWorld(): World {
  const w = Bundles.newWorld();
  w.individual("order", { type: "Order" }).set("sets", ["combo"]);
  w.individual("combo").set("contents", ["tea", "coffee", "cake"]);
  w.individual("tea", { type: "Drink" });
  w.individual("coffee", { type: "Drink" });
  w.individual("cake", { type: "Snack" });
  return w;
}

// examples/drink_offer.rb
export const DrinkOffer = define({ prefix: "https://example.org/drink-offer#" }, (s) => {
  s.concept("Order", (c) => {
    c.property("items", { multiple: true });
    c.property("paid", { subPropertyOf: "items", disjointWith: "gifts", multiple: true });
    c.property("gifts", { subPropertyOf: "items", multiple: true });
    c.property("beverages", { subPropertyOf: "items", range: "Drink", multiple: true });
    // 排他的な両方の下位にあるので、このプロパティは値を持てない。
    c.property("both", { subPropertyOf: ["paid", "gifts"] });
  });
  s.concept("Drink", (c) => c.disjointWith("Cake"));
  s.concept("Coffee", (c) => c.subClassOf("Drink"));
  s.concept("Cake");
  s.concept("NeedBoth", (c) => c.subClassOf(minCardinality("both", 1)));
  s.concept("TwoPaidDrinks", (c) => c.subClassOf(minCardinality("paid", 2, { isA: "Drink" })));
  s.concept("FreeDrink", (c) => c.subClassOf(someValuesFrom("gifts", { isA: "Drink" })));
  s.concept("MaxTwoDrinks", (c) => c.subClassOf(maxCardinality("items", 2, { isA: "Drink" })));
  s.concept("ThreeDrinks", (c) => c.equivalentTo(minCardinality("items", 3, { isA: "Drink" })));
  s.concept("NoFreeDrink", (c) => c.equivalentTo(maxCardinality("gifts", 0, { isA: "Drink" })));
  s.concept("BeveragesAreDrinks", (c) => c.equivalentTo(allValuesFrom("beverages", { isA: "Drink" })));
});

// examples/flights.rb
export const Flights = define({ prefix: "https://example.org/flights#" }, (s) => {
  s.concept("Tray", (c) => c.property("items", { multiple: true }));
  s.concept("BrewPair", (c) => {
    c.subClassOf("Tray");
    c.equivalentTo(exactCardinality("items", 2, { isA: unionOf("Coffee", "Tea") }));
    return { pair_discount: () => "コーヒー・紅茶の2杯割引" };
  });
  s.concept("TwoOrMoreBrews", (c) => {
    c.subClassOf("Tray");
    c.equivalentTo(minCardinality("items", 2, { isA: unionOf("Coffee", "Tea") }));
  });
  s.concept("TwoNonSweets", (c) => {
    c.subClassOf("Tray");
    c.equivalentTo(minCardinality("items", 2, { isA: complementOf("Sweet") }));
    return { share_card: () => "菓子以外が2点以上" };
  });
  s.concept("SingleBrew", (c) => {
    c.subClassOf("Tray");
    c.subClassOf(maxCardinality("items", 1, { isA: unionOf("Coffee", "Tea") }));
  });
  s.concept("SweetsOnly", (c) => {
    c.subClassOf("Tray");
    c.subClassOf(maxCardinality("items", 0, { isA: complementOf("Sweet") }));
  });
  s.concept("Drink", (c) => c.disjointWith("Sweet"));
  s.concept("Coffee", (c) => c.subClassOf("Drink"));
  s.concept("Tea", (c) => c.subClassOf("Drink"));
  s.concept("Sweet");
});

export function flightsWorld(): World {
  const w = Flights.newWorld();
  w.individual("tray", { type: "Tray" }, (tray) => {
    tray.set("items", ["coffee", "blend", "cake"]);
    tray.closeProperty("items");
  });
  w.individual("coffee", { type: "Coffee" });
  w.individual("blend", { type: ["Coffee", "Tea"] });
  w.individual("cake", { type: "Sweet" });
  w.assertDifferent("coffee", "blend");
  return w;
}

// examples/gift_set.rb
export const GiftSet = define({ prefix: "https://example.org/gift-set#" }, (s) => {
  s.concept("Order", (c) => {
    c.property("items", { multiple: true, domain: "Order" });
    c.property("paid_items", { subPropertyOf: "items", disjointWith: "gifts", multiple: true });
    c.property("specials", { subPropertyOf: "paid_items", multiple: true });
    c.property("gifts", { subPropertyOf: "items", multiple: true });
    c.property("featured", { subPropertyOf: "items" });
    c.property("drinks", { subPropertyOf: "items", range: "Drink" });
  });
  s.concept("Drink", (c) => {
    c.disjointWith("Cake");
    return { serve: () => "pour" };
  });
  s.concept("Cake");
  s.concept("TwoPaid", (c) => c.subClassOf(minCardinality("paid_items", 2)));
  s.concept("TwoSpecials", (c) => c.subClassOf(minCardinality("specials", 2)));
  s.concept("OneGift", (c) => c.subClassOf(minCardinality("gifts", 1)));
  s.concept("OneFeatured", (c) => c.subClassOf(minCardinality("featured", 1)));
  s.concept("MaxTwo", (c) => c.subClassOf(maxCardinality("items", 2)));
  s.concept("MaxThree", (c) => c.subClassOf(maxCardinality("items", 3)));
  s.concept("ExactlyThree", (c) => c.subClassOf(exactCardinality("items", 3)));
  s.concept("TwoDrinks", (c) => c.subClassOf(minCardinality("drinks", 2)));
  s.concept("Pair", (c) => c.equivalentTo(minCardinality("items", 2, { isA: "Drink" })));
  s.concept("AllDrinks", (c) => c.equivalentTo(allValuesFrom("items", { isA: "Drink" })));
  s.concept("Large", (c) => c.equivalentTo(minCardinality("items", 3)));
  s.concept("LimitedGift", (c) => c.equivalentTo(maxCardinality("gifts", 1)));
  s.concept("NoGifts", (c) => c.equivalentTo(maxCardinality("gifts", 0)));
});

// examples/pantry.rb
export const Pantry = define({ prefix: "https://example.org/pantry#" }, (s) => {
  s.concept("Order", (c) => c.property("items", { multiple: true }));
  s.concept("Product", (c) => c.property("ingredients", { multiple: true, domain: "Product" }));
  s.concept("Plant", (c) => c.disjointWith("Dairy"));
  s.concept("Dairy");
  s.concept("PlantOption", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(someValuesFrom("items", { isA: allValuesFrom("ingredients", { isA: "Plant" }) }));
    return { plant_option: () => "材料がすべて植物性の商品あり" };
  });
  s.concept("DairyFreeOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(allValuesFrom("items", { isA: allValuesFrom("ingredients", { notA: "Dairy" }) }));
    return { dairy_free_menu: () => "全商品で乳製品不使用" };
  });
});

export function pantryWorld(): World {
  const w = Pantry.newWorld();
  w.individual("order", { type: "Order" }).set("items", ["tea", "latte"]);
  w.individual("tea").set("ingredients", ["leaves"]);
  w.individual("latte").set("ingredients", ["oats"]);
  w.individual("leaves", { type: "Plant" });
  w.individual("oats", { type: "Plant" });
  w.individual("milk", { type: "Dairy" });
  return w;
}

// examples/roasts.rb
export const Roasts = define({ prefix: "https://example.org/roasts#" }, (s) => {
  s.concept("Order", (c) => c.property("items", { multiple: true }));
  s.concept("Product", (c) => c.property("beans", { multiple: true, domain: "Product" }));
  s.concept("LocalOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(someValuesFrom("items", { isA: someValuesFrom("beans", { isA: "LocalBean" }) }));
    return { origin_badge: () => "地元産の豆を使った商品あり" };
  });
  s.concept("AllLocalOrder", (c) => {
    c.subClassOf("Order");
    c.equivalentTo(allValuesFrom("items", { isA: someValuesFrom("beans", { isA: "LocalBean" }) }));
    return { local_menu: () => "全商品に地元産の豆を使用" };
  });
  s.concept("LocalBean", (c) => c.disjointWith("ImportedBean"));
  s.concept("ImportedBean");
});

export function roastsWorld(): World {
  const w = Roasts.newWorld();
  w.individual("order", { type: "Order" }).set("items", ["latte", "mocha"]);
  w.individual("latte").set("beans", ["local", "imported"]);
  w.individual("mocha").set("beans", ["local"]);
  w.individual("local", { type: "LocalBean" });
  w.individual("imported", { type: "ImportedBean" });
  return w;
}

// examples/tasting.rb
export const Tasting = define({ prefix: "https://example.org/tasting#" }, (s) => {
  s.concept("Box", (c) => c.property("items", { multiple: true }));
  s.concept("TastingBox", (c) => {
    c.subClassOf("Box");
    c.equivalentTo(allValuesFrom("items", { isA: unionOf("Coffee", "Tea") }));
    return { menu_card: () => "コーヒー・紅茶の飲み比べ" };
  });
  s.concept("HasDrinkChoice", (c) => {
    c.subClassOf("Box");
    c.equivalentTo(someValuesFrom("items", { isA: unionOf("Coffee", "Tea") }));
    return { brew_guide: () => "抽出ガイド付き" };
  });
  s.concept("HasNonCoffee", (c) => {
    c.subClassOf("Box");
    c.equivalentTo(someValuesFrom("items", { isA: complementOf("Coffee") }));
    return { alternative: () => "コーヒー以外もあり" };
  });
  s.concept("CoffeeFreeBox", (c) => {
    c.subClassOf("Box");
    c.equivalentTo(allValuesFrom("items", { isA: complementOf("Coffee") }));
  });
  s.concept("NoCoffee", (c) => c.equivalentTo(complementOf("Coffee")));
  s.concept("DrinkChoice", (c) => c.equivalentTo(unionOf("Coffee", "Tea")));
  s.concept("Drink");
  s.concept("Coffee", (c) => {
    c.subClassOf("Drink");
    c.disjointWith("Tea");
  });
  s.concept("Tea", (c) => {
    c.subClassOf("Drink");
    return { steep: () => "茶葉を蒸らす" };
  });
  s.concept("Snack", (c) => c.disjointWith("Drink"));
});

export function tastingWorld(): World {
  const w = Tasting.newWorld();
  w.individual("gift", { type: "TastingBox" }).set("items", ["sample"]);
  w.individual("sample");
  return w;
}
