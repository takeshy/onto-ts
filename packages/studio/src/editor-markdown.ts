import MarkdownIt from "markdown-it/browser";

// Replies are untrusted. Keep raw HTML escaped and never fetch model-supplied images.
const md = MarkdownIt({ html: false, breaks: true });
md.validateLink = href => /^https?:\/\//i.test(href);
md.renderer.rules.image = (tokens, i, options, env, renderer) =>
  md.utils.escapeHtml(renderer.renderInlineAsText(tokens[i]!.children ?? [], options, env));
md.renderer.rules.link_open = (tokens, i, options, _env, renderer) => {
  const link = tokens[i]!;
  link.attrSet("target", "_blank");
  link.attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, i, options);
};

// Scroll wide tables within the reply. Use classes for alignment under Studio's CSP.
md.renderer.rules.table_open = () => '<div class="ai-table"><table>';
md.renderer.rules.table_close = () => "</table></div>";
for (const tag of ["th", "td"]) {
  md.renderer.rules[tag + "_open"] = (tokens, i) => {
    const style = tokens[i]!.attrGet("style");
    if (style === "text-align:right") return `<${tag} class="align-right">`;
    if (style === "text-align:center") return `<${tag} class="align-center">`;
    return `<${tag}>`;
  };
}

export function renderAnswerMarkdown(text: string): string {
  return md.render(text);
}
