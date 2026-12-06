export function make(tag, text = null, attrs = {}) {
  const element = document.createElement(tag);
  if (text !== null) element.textContent = text;
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, value);
  return element;
}

export function button(text, action, kind = "") {
  const control = make("button", text, { type: "button", class: kind });
  control.addEventListener("click", action);
  return control;
}

export function textField(type, value, attrs = {}) {
  const result = make("input", null, { type, ...attrs });
  result.value = value ?? "";
  return result;
}

export function dropdown(items, current) {
  const control = make("select");
  choices(control, items, current);
  return control;
}

export function choices(control, items, current) {
  control.replaceChildren(...items.map(([id, text]) => new Option(text, id, false, String(id) === String(current))));
  control.disabled = !items.length;
}

export function label(title, input) {
  const field = make("label", title);
  field.append(input);
  return field;
}

export function actions(...nodes) {
  const group = make("div", null, { class: "studio-controls" });
  group.append(...nodes);
  return group;
}

export function note(node, content, alert = false) {
  node.textContent = content;
  node.dataset.warning = String(alert);
}

export function section(dialog, title, explanation) {
  const head = make("header", null, { class: "studio-head" });
  const caption = make("div");
  caption.append(make("h2", title), make("p", explanation));
  head.append(caption, button("关闭", () => dialog.close()));
  dialog.replaceChildren(head);
  dialog.setAttribute("aria-label", title);
}

export function stat(name, value) {
  const frame = make("div", null, { class: "studio-value" });
  frame.append(make("span", name), make("strong", value));
  return frame;
}

export function table(labels, data) {
  const frame = make("div", null, { class: "studio-table" });
  const contents = make("table");
  const header = contents.createTHead().insertRow();
  for (const value of labels) header.append(make("th", value, { scope: "col" }));
  const body = contents.createTBody();
  for (const row of data) {
    const tr = body.insertRow();
    for (const value of row) {
      const td = tr.insertCell();
      if (value instanceof Node) td.append(value);
      else td.textContent = value ?? "—";
    }
  }
  frame.append(contents);
  return frame;
}

export function download(data, media, name) {
  const file = URL.createObjectURL(new Blob([data], { type: media }));
  const reference = make("a", null, { href: file, download: name });
  document.body.append(reference);
  reference.click();
  reference.remove();
  setTimeout(() => URL.revokeObjectURL(file), 1500);
}

export function fixed(number, digits = 2) {
  return number === null || number === undefined ? "—" : number.toFixed(digits);
}

export function localDate() {
  const current = new Date();
  return new Date(current.valueOf() - current.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}
