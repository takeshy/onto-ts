# Using jp-tax-okf Ontologies

[takeshy/jp-tax-okf](https://github.com/takeshy/jp-tax-okf) is an [Open Knowledge Format (OKF)](https://github.com/open-knowledge-format/open-knowledge-format) bundle covering Japanese individual business income tax rules—depreciation, deductible expenses, mixed business/personal expenses, and the blue return special deduction—with full statutory citations.  
Its `ontologies/*.md` notes can be loaded directly into `onto-ts` for reasoning, testing, and visual inspection.

> **Disclaimer**: `jp-tax-okf` is an unverified sample bundle and has not been reviewed by a licensed tax accountant. Always verify against primary statutes and a tax professional before filing.

## Included Ontologies

| File | Scope |
| --- | --- |
| [`ontologies/asset.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/asset.md) | Depreciation & small-value assets (including pre/post 2026-04-01 SME special deduction) |
| [`ontologies/blue-return.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/blue-return.md) | Blue return special deduction tiers (2026 and 2027 tax years) |
| [`ontologies/expense.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/expense.md) | General business expenses & non-deductible items |
| [`ontologies/shared-expense.md`](https://github.com/takeshy/jp-tax-okf/blob/main/ontologies/shared-expense.md) | Mixed business/personal expense allocation |

---

## 1. Open in onto-ts Studio (Web Editor)

1. Download or clone `ontologies/asset.md` from `jp-tax-okf`.
2. Start **onto-ts Studio** from the `onto-ts` repository root:

```bash
npm run editor
```

3. Click **Open** in the top bar and select `ontologies/asset.md`.

![onto-ts Studio displaying jp-tax-okf/ontologies/asset.md](../images/jp-tax-studio-diagram.png)

- The **Diagram** tab renders all 6 concepts (`ShogakuAsset`, `IkkatsuOption`, `ChushoTokureiOption`, etc.) so you can inspect or experiment with thresholds interactively.
- The **Test results** pane runs all 16 saved test cases / 80 checks (`80 / 80`) along with **Rule coverage (`29 / 29`)**, **Condition coverage**, and **MC/DC**.
- Click **Try form** to enter only the facts you know and inspect live verdicts and statutory citations.

---

## 2. Classify, Inspect Missing Facts & Citations in TypeScript

Load a Markdown ontology note with `validateOntology()`, then run `worldFromFacts()` → `reason()` → `snap.report()`.

In this example, a ¥150,000 business PC acquired on `2026-04-01` is evaluated against the post-reform SME special deduction (`ChushoTokureiOption`) as the employee count changes:

```ts
import { readFileSync } from "node:fs";
import { validateOntology, worldFromFacts } from "onto-ts";

const md = readFileSync("path/to/jp-tax-okf/ontologies/asset.md", "utf8");
const checked = validateOntology(md);
if (!checked.ok) {
  throw new Error(checked.issues.map(i => `${i.path}: ${i.message}`).join("\n"));
}
const { schema } = checked;

const base = {
  acquisition_cost: 150000,
  acquired_on: "2026-04-01",
  lease_asset: false,
  useful_life_under_1_year: false,
  lent_not_main_business: false,
  blue_return: true,
  within_annual_cap: true,
};

for (const employees of [undefined, 400, 401]) {
  const values = employees === undefined ? base : { ...base, employees };
  const snap = worldFromFacts(schema, {
    individuals: { pc: { types: ["Asset"], values } },
  }).reason();

  const concept = snap.report("pc", {
    concepts: ["ChushoTokureiOption"],
  }).concepts[0];

  console.log({
    employees,
    status: concept.status,
    missing: concept.missing?.map(m => m.message),
    citations: concept.citations.map(c => c.title),
  });
}
```

### Observed Output

| `employees` | `status` | Result |
| --- | --- | --- |
| `undefined` | `unknown` | `missing` reports that `:employees` needs a value between `0` and `400` |
| `400` | `entailed` | `citations` lists Special Taxation Measures Act Art. 28-2, Enforcement Order Art. 18-5, and the 2026 supplementary provisions |
| `401` | `refuted` | Exceeds the 400-employee cap (with statutory citations) |

---

## 3. Validate, Test & Generate Reports from the CLI

You can also run the saved test suite and generate Markdown reports directly from the command line:

```bash
# Validate the ontology definition
npx onto-ts validate path/to/jp-tax-okf/ontologies/asset.md

# Run all 16 saved test cases (80 checks) with coverage
npx onto-ts test path/to/jp-tax-okf/ontologies/asset.md --coverage

# Render a Markdown decision report for a facts JSON file
npx onto-ts report path/to/jp-tax-okf/ontologies/asset.md facts.json --id pc --format markdown
```
