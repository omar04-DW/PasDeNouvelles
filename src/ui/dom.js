// Minimal DOM builder. Text always becomes a text node and there is no way to
// pass raw HTML, so an offer copied from a web page can never inject markup.

const SVG_NS = "http://www.w3.org/2000/svg";

function build(node, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "value") node.value = value;
    else if (key === "checked") node.checked = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat(3).filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

/** h("p", { class: "muted" }, "text", otherNode) */
export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const s = (tag, props, ...children) => build(document.createElementNS(SVG_NS, tag), props, children);

const PATHS = {
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM12 7v5l3 2",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  board: "M4 4h4.5v16H4zM10 4h4.5v10H10zM16 4h4.5v13H16z",
  chart: "M4 4v16h16M8 15l4-5 3 3 5-6",
  settings: "M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4",
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-4-4",
  open: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  mail: "M3 5h18v14H3zM3 7l9 6 9-6",
  check: "M5 12.5l4.5 4.5L19 7",
  back: "M19 12H5M11 6l-6 6 6 6",
  alert: "M12 4 2.5 20h19L12 4ZM12 10v4M12 17h.01",
  school: "M2 9l10-5 10 5-10 5L2 9ZM6 11.5V17c3 2.5 9 2.5 12 0v-5.5",
};

export function icon(name) {
  return s("svg", { class: "icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, s("path", { d: PATHS[name] }));
}

/** Flat letterbox: the product's mark, in one solid colour. */
export function logo() {
  return s("svg", { class: "logo", viewBox: "0 0 24 24", "aria-hidden": "true" },
    s("rect", { x: 2, y: 3, width: 20, height: 18, rx: 5, class: "logo-box" }),
    s("rect", { x: 6, y: 8.5, width: 12, height: 3, rx: 1.5, class: "logo-slot" }));
}

/** Postmark with the number of days of silence, the signature of the product. */
export function postmark(days, due) {
  return s("svg", { class: due ? "postmark due" : "postmark", viewBox: "0 0 64 64", role: "img", "aria-label": `${days} ${days > 1 ? "jours" : "jour"} d’attente` },
    s("circle", { cx: 32, cy: 32, r: 30 }),
    s("circle", { cx: 32, cy: 32, r: 25.5, class: "inner" }),
    s("text", { x: 32, y: 34, class: "days" }, String(days)),
    s("text", { x: 32, y: 47, class: "unit" }, days > 1 ? "jours" : "jour"));
}

let toastTimer = 0;

export function toast(message, action = null) {
  document.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const node = h("div", { class: "toast", role: "status" }, h("span", null, message),
    action && h("button", { class: "link", onclick: () => { node.remove(); action.run(); } }, action.label));
  document.body.append(node);
  toastTimer = setTimeout(() => node.remove(), action ? 8000 : 4000);
}

export function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  h("a", { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const plural = (count, one, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
