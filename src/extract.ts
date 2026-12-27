import type { RawLabel } from "./labels.js";
import type { Kind } from "./words.js";

export interface RawNumber {
  text: string;
  label: RawLabel | null;
  /** It belongs to another number: the change next to a value, or the second number in a cell. */
  side: boolean;
  /** The date range that applies. "several" when the page shows more than one, and it is not clear which. */
  range: { text: string; control: boolean; whole: boolean } | "several" | null;
  filters: [name: string, value: string][];
  /** The address that the number or its card links to. */
  link: string | null;
}

export interface RawPage {
  numbers: RawNumber[];
  /** Texts that say how long a list is. Their marks follow those of the numbers. */
  counts: string[];
  /** The date range that the page is set to. */
  range: RawNumber["range"];
  /** There is a table with rows, so "No results" is about something else. */
  filled: boolean;
  heading: string;
  /** Elements with data-metric and a text with digits that could not be read. */
  unread: [metric: string, text: string][];
  /** The page has a field for a password. */
  login: boolean;
}

/** What is needed for a picture: the number, and the elements around it. */
export interface Mark {
  number: Element;
  label: Element | null;
  frame: Element[];
}

/** What the texts of a page are. */
export interface Known {
  words: [text: string, kind: Kind, period: boolean][];
  /** Texts that say how long a list is. `whole` when a part of the text would say something else. */
  counts: [text: string, whole: boolean][];
  /** Texts with one number in them, for data-metric. */
  inside: string[];
}

/**
 * Runs inside the page, so it can use nothing from outside this function.
 * Without `given`, it returns all short texts. With what each text is, it returns the numbers and their labels.
 */
export function inPage(given: Known | null): { texts: string[]; page: RawPage; marks: Mark[] } {
  interface Piece {
    kind: Kind;
    text: string;
    el: Element;
    box: DOMRect;
    /** The element itself and everything around it, from the inside to the outside. */
    path: Element[];
    link: boolean;
  }
  const LONGEST = 80;
  const CONTROLS = "button,select,input,textarea,[role=button],[role=combobox],[role=tab],[role=radio],[role=option],[role=switch],[role=checkbox],[role=menuitem],[role=menuitemradio]";
  const SKIPPED = "script,style,noscript,template,svg,canvas,video,audio,iframe,object,code,pre,nav,[role=navigation],[role=menu],[role=menubar],[role=contentinfo],[contenteditable=true]";

  const known = new Map((given?.words ?? []).map(([text, kind, period]) => [text, { kind, period }]));
  const tidy = (text: string): string => text.replace(/[ \t\r\n\f]+/g, " ").trim();
  const textOf = (el: Element): string => ((el.textContent ?? "").length > 400 ? "" : tidy((el as HTMLElement).innerText ?? el.textContent ?? ""));
  const up = (node: Node): Element | null => {
    const root = node.getRootNode();
    return (node as Element).assignedSlot ?? node.parentElement ?? (root instanceof ShadowRoot ? root.host : null);
  };
  const childrenOf = (el: Element): Node[] => {
    if (el.shadowRoot) return [...el.shadowRoot.childNodes];
    const given = el instanceof HTMLSlotElement ? el.assignedNodes({ flatten: true }) : [];
    return given.length ? given : [...el.childNodes];
  };
  const hidden = (el: Element): boolean => {
    const style = getComputedStyle(el);
    if (style.display === "contents") return false;
    if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return true;
    // Text for screen readers is often in a box of one pixel.
    const { width, height } = el.getBoundingClientRect();
    return (width <= 1 || height <= 1) && style.overflow !== "visible";
  };
  const skipped = (el: Element): boolean => el.matches(SKIPPED) || (el.localName === "footer" && !el.closest("main,article,section,aside"));

  /** The pages of a list, often with "1–20 of 134". */
  const paging = (el: Element): boolean => el.matches("nav,[role=navigation]") && /pagin/i.test(`${el.getAttribute("aria-label")} ${el.getAttribute("class")}`);

  // A card can be a button as a whole. Smaller ones are controls.
  const isControl = (el: Element): boolean => {
    if (el.matches("select,input,textarea")) return true;
    if (el.matches(CONTROLS)) return el.getBoundingClientRect().height < 60;
    const word = known.get(textOf(el));
    if (!word?.period) return false;
    const parent = up(el);
    return el.localName === "a" || (getComputedStyle(el).cursor === "pointer" && (!parent || getComputedStyle(parent).cursor !== "pointer"));
  };
  const chosen = (el: Element): string => {
    if (el instanceof HTMLSelectElement) return tidy(el.selectedOptions[0]?.text ?? "");
    if (el instanceof HTMLInputElement) return el.type === "radio" || el.type === "checkbox" ? tidy(el.labels?.[0]?.innerText ?? "") : tidy(el.value);
    return textOf(el);
  };

  if (!given) {
    const texts = new Set<string>();
    const keep = (text: string): void => {
      if (text && text.length <= LONGEST) texts.add(text);
    };
    const collect = (el: Element): void => {
      if ((skipped(el) && !paging(el)) || hidden(el)) return;
      keep(el.matches("select,input,textarea") ? (el.matches("[type=password]") ? "" : chosen(el)) : textOf(el));
      for (const child of childrenOf(el)) {
        if (child instanceof Text) keep(tidy(child.data));
        else if (child instanceof Element) collect(child);
      }
    };
    if (document.body) collect(document.body);
    return { texts: [...texts], page: { numbers: [], counts: [], range: null, filled: false, heading: "", unread: [], login: false }, marks: [] };
  }

  // 1. Cut the page into pieces: numbers, texts and controls, in the order of the page.
  const pieces: Piece[] = [];
  const controls = new Set<Element>();
  let login = false;
  const isNumber = (kind: Kind | undefined): boolean => kind !== undefined && !["text", "noise", "versus", "period"].includes(kind);

  const add = (kind: Kind, text: string, el: Element, box: DOMRect): void => {
    if (box.width < 2 || box.height < 2) return;
    const path: Element[] = [];
    for (let at: Element | null = el; at; at = up(at)) path.push(at);
    pieces.push({ kind, text, el, box, path, link: path.some((one) => one.localName === "a") });
  };
  /** One text, also when a part of it is bold. */
  const flat = (el: Element): boolean =>
    !el.shadowRoot && [...el.querySelectorAll("*")].every((one) => ["inline", "none"].includes(getComputedStyle(one).display) && !one.shadowRoot && !isNumber(known.get(textOf(one))?.kind) && !one.matches(CONTROLS));
  /** "You have <b>12</b> new orders" */
  const inSentence = (el: Element): boolean => {
    const [before, after] = [el.previousSibling, el.nextSibling];
    return getComputedStyle(el).display === "inline" && before instanceof Text && after instanceof Text && /\p{L}{2}[^:]*$/u.test(before.data) && !/:\s*$/.test(before.data) && /\p{L}{2}/u.test(after.data);
  };
  const inside = new Set(given.inside);
  const unread: RawPage["unread"] = [];
  const visit = (el: Element): void => {
    const from = pieces.length;
    cut(el);
    // data-metric around "12 hosts": the text as a whole is the number.
    if (!el.matches("[data-metric]") || pieces.length === from || pieces.slice(from).some(({ kind }) => isNumber(kind))) return;
    const text = textOf(el);
    if (inside.has(text)) {
      pieces.length = from;
      add("number", text, el, el.getBoundingClientRect());
    } else if (/\d/.test(text)) unread.push([el.getAttribute("data-metric")!, text]);
  };
  const cut = (el: Element): void => {
    if (skipped(el) || hidden(el)) return;
    if (isControl(el)) {
      if (el.matches("input[type=password]")) login = true;
      controls.add(el);
      return;
    }
    // "30 days" next to a radio button is a choice and not a number.
    if (el instanceof HTMLLabelElement && el.control?.matches("[type=radio],[type=checkbox]")) return void controls.add(el.control);
    const text = textOf(el);
    const word = known.get(text);
    // Something around the element with the name must not hide it.
    if (word && word.kind !== "opaque" && (isNumber(word.kind) || word.kind === "period") && !el.querySelector("[data-metric],[aria-labelledby]")) return add(isNumber(word.kind) && inSentence(el) ? "noise" : word.kind, text, el, el.getBoundingClientRect());
    if (text && !el.querySelector("[data-metric]") && flat(el)) return add(word?.kind ?? "noise", text, el, el.getBoundingClientRect());
    for (const child of childrenOf(el)) {
      if (child instanceof Element) visit(child);
      else if (child instanceof Text && tidy(child.data)) {
        const range = document.createRange();
        range.selectNodeContents(child);
        const own = tidy(child.data);
        add(known.get(own)?.kind ?? "noise", own, el, range.getBoundingClientRect());
      }
    }
  };
  if (document.body) visit(document.body);

  const gap = (a: DOMRect, b: DOMRect): [across: number, down: number] => [Math.max(0, a.left - b.right, b.left - a.right), Math.max(0, a.top - b.bottom, b.top - a.bottom)];
  const far = (a: DOMRect, b: DOMRect): number => gap(a, b)[0] + gap(a, b)[1];
  // A percentage right after a value is its change, when it is negative or when "from last month" follows.
  pieces.forEach((piece, i) => {
    if (piece.kind !== "minus" && !(piece.kind === "number" && piece.text.endsWith("%"))) return;
    const before = pieces[i - 1];
    const beside = before?.kind === "number" && far(before.box, piece.box) <= 60;
    if (beside && (piece.kind === "minus" || pieces[i + 1]?.kind === "versus")) piece.kind = "change";
    else piece.kind = "number";
  });

  // A value that cannot be read, such as "12:30", still owns its label. Otherwise the next number would get it.
  const values = pieces.filter(({ kind }) => kind === "number" || kind === "missing" || kind === "pair" || kind === "opaque");
  /** The pieces and the numbers in every element. */
  const within = new Map<Element, Piece[]>();
  const numbers = new Map<Element, Piece[]>();
  const put = (map: Map<Element, Piece[]>, list: Piece[]): void => {
    for (const piece of list) {
      for (const el of piece.path) {
        const here = map.get(el);
        if (here) here.push(piece);
        else map.set(el, [piece]);
      }
    }
  };
  put(within, pieces);
  put(numbers, values);
  const valuesIn = (el: Element): Piece[] => numbers.get(el) ?? [];
  const closest = (piece: Piece, selector: string): Element | undefined => piece.path.find((el) => el.matches(selector));

  // 2. The date range and the other filters of each number.
  interface Filter {
    name: string;
    text: string;
    at: Element;
    control: boolean;
    scope: Element | undefined;
  }
  /** A filter works for the smallest part of the page around it that has numbers. */
  const scopeOf = (from: Element): Element | undefined => {
    for (let at: Element | null = from; at; at = up(at)) if (valuesIn(at).length) return at;
    return undefined;
  };
  const ranges: Filter[] = [];
  const filters: Filter[] = [];
  const range = (text: string, at: Element, control: boolean): void => void ranges.push({ name: "range", text, at, control, scope: scopeOf(at) });

  const isOn = (el: Element): boolean =>
    ["aria-pressed", "aria-selected", "aria-checked", "data-active", "data-selected"].some((name) => el.getAttribute(name) === "true") ||
    (el.hasAttribute("aria-current") && el.getAttribute("aria-current") !== "false") ||
    /^(active|on|checked)$/.test(el.getAttribute("data-state") ?? "") ||
    [...el.classList].some((name) => /^(is-)?(active|selected|current)$|[-_](active|selected)$/i.test(name) && !name.includes(":")) ||
    (el instanceof HTMLInputElement && el.checked);
  const look = (el: Element): string => {
    const { backgroundColor, color, fontWeight, borderBottomColor, boxShadow } = getComputedStyle(el);
    return [backgroundColor, color, fontWeight, borderBottomColor, boxShadow].join();
  };

  const dates: HTMLInputElement[] = [];
  const buttons: Element[] = [];
  for (const el of controls) {
    if (el instanceof HTMLInputElement && /^(date|month|week|datetime-local)$/.test(el.type)) {
      if (el.value) dates.push(el);
      continue;
    }
    if (el.matches("[type=password],textarea")) continue;
    const text = chosen(el);
    if (known.get(text)?.period) {
      if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && el.type !== "radio" && el.type !== "checkbox")) range(text, el, true);
      else buttons.push(el);
    } else if (el instanceof HTMLSelectElement || el.matches("[role=combobox]:not(input)")) {
      const name = tidy((el as HTMLSelectElement).labels?.[0]?.innerText || el.getAttribute("aria-label") || el.getAttribute("name") || el.id || "filter").replace(/:$/, "");
      const says = text && !/^(all|any|select|choose|none|every)\b|^\W*$/i.test(text) && !/^\d+( ?\/ ?page| per page| rows)?$/i.test(text);
      if (says && !/sort|order.?by|per.?page|page.?size|rows|lang|locale|theme|column|view|group.?by/i.test(name)) filters.push({ name, text, at: el, control: true, scope: scopeOf(el) });
    }
  }
  if (dates.length === 1) range(`${dates[0]!.value} – ${dates[0]!.value}`, dates[0]!, true);
  else if (dates.length === 2) range(`${dates[0]!.value} – ${dates[1]!.value}`, dates[0]!, true);
  else for (const el of dates) range("", el, true);
  // Of "7D 30D 90D", only the button that is on counts. It has an attribute that says so, or it looks different.
  for (const el of buttons) {
    const group = buttons.filter((one) => up(one) === up(el) || (up(one) && up(up(one)!) === up(up(el)!)));
    if (group.length === 1) range(chosen(el), el, true);
    else if (isOn(el)) range(chosen(el), el, true);
    else if (!group.some(isOn)) {
      const odd = group.filter((one) => group.filter((other) => look(other) === look(one)).length === 1);
      if (group.length > 2 && odd.length === 1) {
        if (odd[0] === el) range(chosen(el), el, true);
      } else if (group[0] === el) range("", el, true);
    }
  }
  // A period in the heading of a table is only about the columns below it. See inTable.
  for (const piece of pieces) if (piece.kind === "period" && !piece.path.some((el) => el.matches("thead,[role=columnheader]"))) range(piece.text, piece.el, false);

  const rangeOf = (value: Piece): RawNumber["range"] => {
    const depth = ({ scope }: Filter): number => (scope ? value.path.indexOf(scope) : -1);
    const mine = ranges.filter((one) => depth(one) >= 0);
    if (!mine.length) return null;
    const nearest = Math.min(...mine.map(depth));
    const [here, scope] = [mine.filter((one) => depth(one) === nearest), value.path[nearest]!];
    const whole = valuesIn(scope).length === values.length;
    const texts = new Set(here.map(({ text }) => text.toLowerCase()));
    if (texts.has("")) return "several";
    if (texts.size === 1) return { text: here[0]!.text, control: here.some(({ control }) => control), whole };
    if (here.some(({ control }) => control)) return "several";
    // Headings such as "Today" and "Yesterday" belong to what follows, or to what comes before when a number is first.
    const follows = (a: Element, b: Element): boolean => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const before = here.filter(({ at }) => follows(at, value.el));
    const after = here.filter(({ at }) => follows(value.el, at));
    const own = follows(valuesIn(scope)[0]!.el, here[0]!.at) ? after[0] : before.at(-1);
    return own ? { text: own.text, control: false, whole: false } : "several";
  };

  // 3. The label of each number.
  interface Named {
    label: RawLabel | null;
    side: boolean;
    frame: Element[];
    /** The element with the label, for the picture. */
    at?: Element;
    /** The text that was used, and how far it is away. */
    by?: Piece;
    away?: number;
  }
  const SIDE: Named = { label: null, side: true, frame: [] };
  const NONE: Named = { label: null, side: false, frame: [] };

  /** The text of a heading, also when the table hides it because a copy stays at the top of the window. */
  const headText = (el: Element): string => {
    const shown = textOf(el);
    if (shown || el.checkVisibility({ visibilityProperty: true })) return shown;
    const texts: string[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.parentElement!.getBoundingClientRect().width > 1) texts.push(tidy((walker.currentNode as Text).data));
    return texts.join(" ").trim();
  };
  /** Tables that scroll often keep their heading in a table of its own, right above. */
  const headAbove = (table: HTMLTableElement, columns: number): HTMLTableRowElement[] => {
    let around = table.parentElement;
    for (let i = 0; i < 4 && around; i++, around = around.parentElement) {
      const other = [...around.querySelectorAll("table")].find((one) => one !== table && one.tHead && one.rows.length === one.tHead.rows.length && one.tHead.rows[0]?.cells.length === columns);
      if (other) return [...other.tHead!.rows];
    }
    return [];
  };

  const inTable = (value: Piece, cell: Element): Named | undefined => {
    const row = closest(value, "tr,[role=row]");
    const table = closest(value, "table,[role=table],[role=grid],[role=treegrid]");
    if (!row || !table || table.matches("[role=presentation],[role=none]")) return undefined;
    if (valuesIn(cell)[0] !== value) return SIDE;
    const cells = [...row.querySelectorAll("td,th,[role=cell],[role=gridcell],[role=rowheader]")].filter((one) => one.closest("tr,[role=row]") === row);
    const place = (one: Element): number => {
      const given = Number(one.getAttribute("aria-colindex"));
      if (given) return given;
      let at = 1;
      for (let before = one.previousElementSibling; before; before = before.previousElementSibling) at += (before as HTMLTableCellElement).colSpan || 1;
      return at;
    };
    const span = (one: Element): number => (one as HTMLTableCellElement).colSpan || 1;
    // The lowest heading with a text counts: some tables have groups above it, or an empty row below it.
    let heads = [...table.querySelectorAll("[role=columnheader]")];
    let body = [...table.querySelectorAll("tr,[role=row]")].filter((one) => one.closest("table,[role=table],[role=grid],[role=treegrid]") === table);
    if (table instanceof HTMLTableElement) {
      const first = table.rows[0];
      const own = table.tHead ? [...table.tHead.rows] : first && table.rows.length > 1 && [...first.cells].every((one) => one.localName === "th") ? [first] : [];
      const head = own.length ? own : headAbove(table, cells.length);
      if (head.length) heads = head.toReversed().flatMap((one) => [...one.cells]);
      body = body.filter((one) => !own.includes(one as HTMLTableRowElement) && one.closest("thead") === null);
    } else body = body.filter((one) => !one.querySelector("[role=columnheader]"));
    if (!body.includes(row)) return NONE;
    const at = place(cell);
    const above = heads.filter((one) => place(one) <= at && at < place(one) + span(one) && headText(one));
    const over = above[0];
    const period = above.slice(1).map(headText).find((text) => known.get(text)?.period);
    const column = over ? headText(over) : "";
    const words = (one: Element): Piece | undefined => within.get(one)?.find(({ kind }) => kind === "text" || kind === "period");
    const head = cells.find((one) => one !== cell && one.matches("th,[role=rowheader]") && words(one)) ?? cells.slice(0, cells.indexOf(cell)).find(words);
    const line = head ? words(head)!.text : "";
    if (column ? !line && body.length > 1 : !line || cells.length > 2) return NONE;
    return { label: { how: "table", row: line || null, column: column || null, ...(period && { period }) }, side: false, frame: [row], ...((head ?? over) && { at: head ?? over }) };
  };

  const nearby = (value: Piece): Named => {
    for (const at of value.path) {
      const all = within.get(at)!;
      const alone = valuesIn(at).length === 1;
      if (alone) {
        const ids = at.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
        const linked = tidy(ids.map((id) => (at.getRootNode() as Document).getElementById(id)?.textContent ?? "").join(" "));
        const label = linked || (at instanceof HTMLOutputElement ? tidy(at.labels[0]?.innerText ?? "") : "");
        if (label) return { label: { how: "linked", text: label }, side: false, frame: [at] };
      }
      const texts = all.filter((one) => one.kind === "text" && !one.path.some(({ localName }) => localName === "h1") && gap(one.box, value.box)[1] <= 160 && gap(one.box, value.box)[0] <= 1200);
      if (!texts.length) {
        const name = alone && at.matches("[role=group],[role=region],[role=figure],section,article,figure,li") ? tidy(at.getAttribute("aria-label") ?? "") : "";
        if (name && !/\d/.test(name)) return { label: { how: "linked", text: name }, side: false, frame: [at] };
        continue;
      }
      const place = all.indexOf(value);
      const before = texts.filter((one) => all.indexOf(one) < place);
      const after = texts.filter((one) => all.indexOf(one) > place);
      const pick = (list: Piece[], last: boolean): Piece | undefined => {
        const plain = list.filter(({ link }) => !link || value.link);
        return last ? (plain.at(-1) ?? list.at(-1)) : (plain[0] ?? list[0]);
      };
      let by: Piece | undefined;
      if (alone) by = pick(before, true) ?? pick(after, false);
      else {
        // "BTC 55% ETH 10%": when each number has a text before it and the last one has none after it, the order is clear.
        const line = all.filter((one) => texts.includes(one) || valuesIn(at).includes(one));
        const places = line.flatMap((one, i) => (texts.includes(one) ? [] : [i]));
        const [first, last] = [-1, 1].map((step) => places.every((i) => texts.includes(line[i + step]!)));
        const own = first !== last ? line[line.indexOf(value) + (first ? -1 : 1)] : undefined;
        // Otherwise, people read what is closest as the label.
        const nearest = Math.min(...texts.map((one) => far(one.box, value.box)));
        const close = texts.filter((one) => far(one.box, value.box) < nearest + 3);
        by = own && far(own.box, value.box) <= 200 ? own : close.length === 1 ? close[0] : (pick(close.filter((one) => before.includes(one)), true) ?? pick(close, false));
      }
      if (!by) return NONE;
      const small = alone && at.getBoundingClientRect().height <= 400;
      return { label: { how: "nearby", text: by.text }, side: false, frame: small ? [at] : [by.el, value.el], at: by.el, by, away: far(by.box, value.box) };
    }
    return NONE;
  };

  const name = (value: Piece): Named => {
    const host = closest(value, "[data-metric]");
    if (host) return valuesIn(host)[0] === value ? { label: { how: "attribute", text: host.getAttribute("data-metric") }, side: false, frame: [host] } : SIDE;
    if (value.kind === "pair") return { label: { how: "text", text: value.text }, side: false, frame: [value.el] };
    const cell = closest(value, "td,th,[role=cell],[role=gridcell],[role=rowheader]");
    const listed = closest(value, "dd");
    if (listed && !cell) {
      let term = listed.previousElementSibling;
      while (term && term.localName !== "dt") term = term.previousElementSibling;
      if (term) return valuesIn(listed)[0] === value ? { label: { how: "linked", text: textOf(term) }, side: false, frame: [term, listed], at: term } : SIDE;
    }
    return (cell && inTable(value, cell)) ?? nearby(value);
  };

  /** The address behind a number: it is in a link, or its card has one link, such as "View all". */
  const linkOf = (value: Piece): string | null => {
    const address = (el: Element): string => (el instanceof HTMLAnchorElement && /^https?:/.test(el.href) && !/^#(?!!?\/)/.test(el.getAttribute("href")!) ? el.href : "");
    const around = closest(value, "a[href]");
    if (around) return address(around) || null;
    for (const at of value.path) {
      if (valuesIn(at).length > 1 || at.matches("body,main,tr,[role=row]") || at.getBoundingClientRect().height > 400) return null;
      const links = new Set([...at.querySelectorAll("a[href]")].map(address).filter(Boolean));
      if (links.size) return links.size === 1 ? [...links][0]! : null;
    }
    return null;
  };

  // 4. How long the list of this page is.
  const counting = new Map(given.counts);
  const lengths = new Map<string, Element>();
  const filled = [...document.querySelectorAll("tbody tr,[role=row]")].some((row) => row.querySelectorAll("td,[role=cell],[role=gridcell]").length > 1 && row.checkVisibility());
  const seek = (el: Element): void => {
    if ((skipped(el) && !paging(el)) || hidden(el) || el.matches(`a,${CONTROLS}`)) return;
    // The cells of a table are about its rows. Only "No hosts found" can be there instead of rows.
    if (el.matches("tbody,[role=row]") && filled) return;
    const text = textOf(el);
    // "12 hosts" and a button next to it are not one text.
    const one = counting.has(text) && !el.querySelector(`a,td,${CONTROLS}`);
    const keep = (its: string): void => void (lengths.has(its) || lengths.set(its, el));
    if (one && (counting.get(text) || [...el.querySelectorAll("*")].every((part) => getComputedStyle(part).display === "inline"))) return keep(text);
    const before = lengths.size;
    for (const child of childrenOf(el)) {
      if (child instanceof Element) seek(child);
      else if (child instanceof Text && counting.has(tidy(child.data))) keep(tidy(child.data));
    }
    // The number and what is counted can be in two boxes.
    if (one && lengths.size === before) keep(text);
  };
  if (document.body) seek(document.body);
  const set = [...new Set(ranges.filter(({ control }) => control).map(({ text }) => text))];
  const title = [...document.querySelectorAll("h1")].find((el) => el.checkVisibility());

  const named = values.map(name);
  const itsRange = values.map(rangeOf);
  // One text is the label of one number, the closest. The same label can be used again for another date range.
  const owners = new Map<string, number>();
  named.forEach(({ by, away }, i) => {
    if (!by) return;
    const range = itsRange[i];
    const key = `${pieces.indexOf(by)} ${range && range !== "several" && !range.control ? range.text : ""}`;
    const other = owners.get(key);
    if (other === undefined || away! < named[other]!.away!) {
      if (other !== undefined) named[other] = SIDE;
      owners.set(key, i);
    } else named[i] = SIDE;
  });

  return {
    texts: [],
    marks: [...values.map(({ el }, i): Mark => ({ number: el, label: named[i]!.at ?? null, frame: named[i]!.frame })), ...[...lengths.values()].map((el): Mark => ({ number: el, label: null, frame: [el] }))],
    page: {
      login,
      counts: [...lengths.keys()],
      range: set.length > 1 || set[0] === "" ? "several" : set[0] ? { text: set[0], control: true, whole: true } : null,
      filled,
      heading: title ? textOf(title) : "",
      unread,
      numbers: values.map((value, i) => ({
        text: value.text,
        label: named[i]!.label,
        side: named[i]!.side || value.kind === "opaque",
        range: itsRange[i]!,
        filters: filters.filter(({ scope }) => scope && value.path.includes(scope)).map(({ name, text }): [string, string] => [name, text]),
        link: linkOf(value),
      })),
    },
  };
}
