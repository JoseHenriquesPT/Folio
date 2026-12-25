import { marked } from "marked";
import TurndownService from "turndown";
import { gfm } from "turndown-plugin-gfm";

export interface MarkdownOptions {
  /** Maps an image source to the link that belongs in the export. */
  resolveImage?: (src: string) => string | null;
  /** Maps a link target to the path that belongs in the export. */
  resolveLink?: (href: string) => string | null;
}

function resolvedLink(node: HTMLElement, options: MarkdownOptions): string | null {
  if (node.nodeName !== "A") return null;
  const href = node.getAttribute("href");
  if (href === null || href === "") return null;
  return options.resolveLink?.(href) ?? null;
}

function createService(options: MarkdownOptions): TurndownService {
  const service = new TurndownService({
    headingStyle: "atx",
    hr: "---",
    bulletListMarker: "-",
    codeBlockStyle: "fenced",
    emDelimiter: "*",
    strongDelimiter: "**",
    linkStyle: "inlined",
  });

  service.use(gfm);

  // The plugin emits a single tilde and turndown pads list markers with three
  // spaces; both read badly in a file someone opens in another editor.
  service.addRule("strikethrough", {
    filter: (node) => ["DEL", "S", "STRIKE"].includes(node.nodeName),
    replacement: (content) => `~~${content}~~`,
  });

  service.addRule("listItem", {
    filter: "li",
    replacement: (content, node) => {
      const element = node as HTMLElement;
      const parent = element.parentElement;
      if (!parent) return content;

      const ordered = parent.tagName === "OL";
      const start = Number.parseInt(parent.getAttribute("start") ?? "1", 10);
      const index = Array.from(parent.children).indexOf(element);
      const marker = ordered ? `${(Number.isNaN(start) ? 1 : start) + index}. ` : "- ";
      const indent = " ".repeat(marker.length);

      const lines = content
        .replace(/[ \t]+$/gm, "")
        .replace(/^\n+|\n+$/g, "")
        .split("\n");
      const kept = lines.filter((line, lineIndex) => {
        if (line !== "") return true;
        if (lineIndex === lines.length - 1) return false;
        return !/^([-*+]|\d+\.)\s/.test(lines[lineIndex + 1] ?? "");
      }).join("\n");

      if (kept.trim() === "") return "";
      return `${marker}${kept.replace(/\n/g, `\n${indent}`)}\n`;
    },
  });

  service.addRule("taskItem", {
    filter: (node) =>
      node.nodeName === "LI" &&
      // Turndown runs in the browser and in Node (the MCP server); the Node
      // DOM implementation is not an HTMLElement instance.
      typeof (node as HTMLElement).getAttribute === "function" &&
      (node as HTMLElement).getAttribute("data-type") === "taskItem",
    replacement: (content, node) => {
      const element = node as HTMLElement;
      const checked = element.getAttribute("data-checked") === "true";
      const text = content.trim().replace(/\n{3,}/g, "\n\n");
      if (text === "") return "";
      const indented = text.replace(/\n/g, "\n    ");
      return `- [${checked ? "x" : " "}] ${indented}\n`;
    },
  });

  service.addRule("image", {
    filter: "img",
    replacement: (_content, node) => {
      const element = node as HTMLElement;
      const original = element.getAttribute("src") ?? "";
      const src = options.resolveImage?.(original) ?? original;
      if (src === "") return "";

      const alt = (element.getAttribute("alt") ?? "").replace(/[[\]]/g, "\\$&");
      const title = element.getAttribute("title");
      return `![${alt}](${src}${title ? ` "${title}"` : ""})`;
    },
  });

  service.addRule("resolvedLink", {
    filter: (node) => resolvedLink(node as HTMLElement, options) !== null,
    replacement: (content, node) => {
      const element = node as HTMLElement;
      const href =
        resolvedLink(element, options) ?? element.getAttribute("href") ?? "";
      const title = element.getAttribute("title");
      return `[${content}](${href}${title ? ` "${title}"` : ""})`;
    },
  });

  return service;
}

export function htmlToMarkdown(
  html: string,
  options: MarkdownOptions = {}
): string {
  if (html.trim() === "") return "";

  const markdown = createService(options).turndown(html);
  if (markdown.trim() === "") return "";

  return `${markdown.replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

// Created lazily: the same module is imported by the Node MCP server, where
// DOMParser does not exist. HTML → Markdown never touches this parser.
let parser: DOMParser | null = null;

function getParser(): DOMParser {
  parser ??= new DOMParser();
  return parser;
}

function trimLeading(element: HTMLElement): void {
  let child = element.firstChild;
  while (child) {
    if (child.nodeType !== Node.TEXT_NODE) return;

    const trimmed = (child.textContent ?? "").replace(/^\s+/, "");
    if (trimmed !== "") {
      child.textContent = trimmed;
      return;
    }

    const next = child.nextSibling;
    child.remove();
    child = next;
  }
}

function trimTrailing(element: HTMLElement): void {
  let child = element.lastChild;
  while (child) {
    if (child.nodeType !== Node.TEXT_NODE) return;

    const trimmed = (child.textContent ?? "").replace(/\s+$/, "");
    if (trimmed !== "") {
      child.textContent = trimmed;
      return;
    }

    const previous = child.previousSibling;
    child.remove();
    child = previous;
  }
}

function markdownTaskLists(html: string): string {
  if (!html.includes('type="checkbox"')) return html;

  const doc = getParser().parseFromString(html, "text/html");

  for (const item of Array.from(doc.querySelectorAll("li"))) {
    const checkbox = item.querySelector('input[type="checkbox"]');
    if (!checkbox || checkbox.closest("li") !== item) continue;

    item.setAttribute("data-type", "taskItem");
    item.setAttribute(
      "data-checked",
      checkbox.hasAttribute("checked") ? "true" : "false"
    );
    checkbox.remove();

    for (const child of Array.from(item.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim() === "") {
        child.remove();
      }
    }

    if (!Array.from(item.children).some((child) => child.tagName === "P")) {
      const paragraph = doc.createElement("p");
      while (item.firstChild && !["UL", "OL"].includes(item.firstChild.nodeName)) {
        paragraph.append(item.firstChild);
      }
      item.prepend(paragraph);
    }

    for (const paragraph of Array.from(item.children)) {
      if (paragraph.tagName !== "P") continue;
      if ((paragraph.textContent ?? "").trim() === "" && !paragraph.querySelector("img")) {
        paragraph.remove();
        continue;
      }
      trimLeading(paragraph as HTMLElement);
      trimTrailing(paragraph as HTMLElement);
      break;
    }

    const lastParagraph = Array.from(item.children)
      .filter((child) => child.tagName === "P")
      .pop();
    if (lastParagraph) trimTrailing(lastParagraph as HTMLElement);
  }

  for (const list of Array.from(doc.querySelectorAll("ul"))) {
    const items = Array.from(list.children).filter((child) => child.tagName === "LI");
    const isTask = (item: Element) => item.getAttribute("data-type") === "taskItem";
    if (!items.some(isTask)) continue;
    if (items.every(isTask)) {
      list.setAttribute("data-type", "taskList");
      continue;
    }

    // TipTap requires task lists and ordinary bullet lists to have separate
    // wrappers. Keep consecutive items together and preserve their order.
    let group: HTMLElement | null = null;
    for (const item of items) {
      const type = isTask(item) ? "taskList" : null;
      if (!group || group.getAttribute("data-type") !== type) {
        group = doc.createElement("ul");
        if (type) group.setAttribute("data-type", type);
        list.before(group);
      }
      group.append(item);
    }
    list.remove();
  }

  return doc.body.innerHTML;
}

export function markdownToHtml(markdown: string, { breaks = false } = {}): string {
  const html = marked.parse(markdown, { gfm: true, breaks, async: false });
  return markdownTaskLists(typeof html === "string" ? html : "");
}
