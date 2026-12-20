import { marked } from "marked";
import DOMPurify from "dompurify";
import hljs from "highlight.js/lib/common";
import renderMathInElement from "katex/contrib/auto-render";
import { ib, actions, toast, h } from "./ui.js";
marked.use({
  extensions: [
    {
      name: "cocoMath",
      level: "inline",
      start(src) {
        return src.search(/\\[([]/);
      },
      tokenizer(src) {
        const m = /^(?:\\\(([\s\S]*?)\\\)|\\\[([\s\S]*?)\\\])/.exec(src);
        if (m) return { type: "cocoMath", raw: m[0] };
      },
      renderer(token) {
        return h(token.raw);
      },
    },
  ],
});
export function markdown(el, text) {
  el.innerHTML = DOMPurify.sanitize(
    marked.parse(text, {
      renderer: Object.assign(new marked.Renderer(), {
        html: (token) => h(token.text),
      }),
    }),
    {
      ALLOWED_TAGS:
        "p br strong em del blockquote pre code ul ol li a table thead tbody tr td th h1 h2 h3 h4 hr sub sup".split(
          " ",
        ),
      ALLOWED_ATTR: ["href", "class"],
      ALLOW_DATA_ATTR: false,
    },
  );
  for (const a of el.querySelectorAll("a")) {
    if (!/^https?:/.test(a.protocol)) a.removeAttribute("href");
    a.target = "_blank";
    a.rel = "noopener noreferrer";
  }
  for (const pre of el.querySelectorAll("pre")) {
    const code = pre.querySelector("code");
    if (code) {
      hljs.highlightElement(code);
      pre.insertAdjacentHTML("afterbegin", ib("code", "copy", "Copy code"));
      pre.querySelector("button").onclick = () =>
        navigator.clipboard
          .writeText(code.textContent)
          .then(() => toast("Copied"));
    }
  }
  renderMathInElement(el, {
    throwOnError: false,
    trust: false,
    maxExpand: 500,
    delimiters: [
      { left: "$$", right: "$$", display: true },
      { left: "\\(", right: "\\)", display: false },
      { left: "\\[", right: "\\]", display: true },
      { left: "$", right: "$", display: false },
    ],
  });
}
actions.code = () => {};
