/// <reference lib="dom" />
import type { FormAnswers } from "./decision-form.ts";
import type { PageData } from "./generate-html.ts";
import { mountPage, type PageOptions } from "./page-view.ts";

export function mountShadow(host: HTMLElement, data: PageData, css: string, options: PageOptions) {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];
  const container = document.createElement(options.embedded ? "div" : "main");
  if (options.embedded) container.className = "embedded";
  root.replaceChildren(container);
  return mountPage(container, data, options);
}

// Define the class only in a browser. Importing Core in Node must not require a DOM.
export function defineElement(name: string, data: PageData, css: string) {
  customElements.define(name, class extends HTMLElement {
    #view?: ReturnType<typeof mountShadow>;

    #mount() {
      return this.#view ??= mountShadow(this, data, css, {
        embedded: true, onDecision: () => this.#notify(),
      });
    }

    #notify() {
      if (!this.isConnected || !this.#view) return;
      this.dispatchEvent(new CustomEvent("decision", {
        detail: structuredClone(this.#view.decision), bubbles: true, composed: true,
      }));
    }

    connectedCallback() {
      // An app may assign .value before a deferred script upgrades the element.
      if (Object.hasOwn(this, "value")) {
        const initial = this.value;
        Reflect.deleteProperty(this, "value");
        try {
          this.value = initial;
        } catch (error) {
          // The host still needs the state of the blank form.
          this.#notify();
          throw error;
        }
      } else {
        this.#mount();
        this.#notify();
      }
    }

    get value(): FormAnswers { return this.#view?.value ?? {}; }
    set value(answers: FormAnswers) { this.#mount().value = answers; }
    reset() { this.#mount().reset(); }
  });
}
