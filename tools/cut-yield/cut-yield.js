/* Cut Yield — worksheet, calculations, results, saving and file handling.
   Plain browser JavaScript. Nothing leaves the visitor's browser. */
(() => {
  "use strict";

  const STORAGE_KEY = "bnf-cut-yield";
  const VERSION = 3;
  const KINDS = ["usable", "byproduct", "waste"];
  const KIND_LABEL = { usable: "Usable", byproduct: "Byproduct", waste: "Waste" };
  const MEASURES = ["measured", "estimated"];
  const MEASURE_LABEL = { measured: "Measured", estimated: "Estimated" };
  const MODES = ["perUnit", "total"];
  const SYSTEMS = ["us", "metric"];
  const UNITS = ["lb", "oz", "lboz", "kg", "g"];
  const UNIT_LABEL = { lb: "lb", oz: "oz", lboz: "lb + oz", kg: "kg", g: "g" };
  const UNIT_WORD = { lb: "pounds", oz: "ounces", lboz: "pounds", kg: "kilograms", g: "grams" };
  const LB_PER_KG = 2.2046226218;
  const TOL = 0.005 / 16; // five thousandths of an ounce, in pounds
  const CATEGORY_KIND = {
    "steaks": "usable", "roast": "usable", "small stir-fry": "usable", "large stir-fry": "usable",
    "ground beef": "usable", "stew meat": "usable", "ribs": "usable",
    "soup bones": "byproduct", "fat": "byproduct", "fat for tallow": "byproduct",
    "waste": "waste", "trim": "waste", "unusable trim": "waste",
  };

  /* ---------- small helpers ---------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const uid = () => "c" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const esc = (v) => String(v ?? "").replace(/[&<>'"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[c]);
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  const money = (v) => usd.format(v);
  const fix = (v, d = 2) => v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  const today = () => new Date().toISOString().slice(0, 10);

  function parseNum(text) {
    const t = String(text ?? "").trim();
    if (!t) return null;
    const v = Number(t);
    return Number.isFinite(v) && v >= 0 ? v : null;
  }

  // Every weight is stored as entered ({ a, b, u }) and converted to pounds only for the math.
  const weight = (u = "lb", a = null, b = null) => ({ a, b, u });
  function toLb(w) {
    const a = w.a || 0;
    if (w.u === "oz") return a / 16;
    if (w.u === "lboz") return a + (w.b || 0) / 16;
    if (w.u === "kg") return a * LB_PER_KG;
    if (w.u === "g") return a * LB_PER_KG / 1000;
    return a;
  }
  const isBlank = (w) => w.a == null && (w.u !== "lboz" || w.b == null);

  /* ---------- display units (follow the worksheet's Units setting) ---------- */

  const metric = () => state.system === "metric";
  const unitShort = () => (metric() ? "kg" : "lb");
  const unitWord = () => (metric() ? "kilogram" : "pound");
  const fmtW = (lb) => (metric() ? `${fix(lb / LB_PER_KG)} kg` : `${fix(lb)} lb`);
  function fmtSmall(lb) {
    const v = Math.abs(lb);
    if (metric()) return v / LB_PER_KG < 1 ? `${fix(v / LB_PER_KG * 1000, 0)} g` : `${fix(v / LB_PER_KG)} kg`;
    return v < 1 ? `${fix(v * 16)} oz` : `${fix(v)} lb (${fix(v * 16)} oz)`;
  }
  const fmtPart = (lb) => (metric() ? fmtSmall(lb) : lb < 1 ? `${fix(lb * 16)} oz` : `${fix(lb)} lb`);
  const perLb = (price) => (price == null ? null : metric() ? price / LB_PER_KG : price); // entered price -> $/lb
  const fmtRate = (dollarsPerLb) => `${money(metric() ? dollarsPerLb * LB_PER_KG : dollarsPerLb)}/${unitShort()}`;

  /* ---------- worksheet shape ---------- */

  const blankRow = (category, unit) => {
    const kind = CATEGORY_KIND[category.toLowerCase()] || "usable";
    return { id: uid(), category, classification: kind, weight: weight(unit), count: null, measure: "measured", retail: null, include: kind === "usable" };
  };

  const blankPackage = (name, system = "us") => {
    const u = system === "metric" ? "kg" : "lb";
    return {
      id: uid(), name, purchase: weight(u),
      pricingMode: "perUnit", pricePerUnit: null, totalPrice: null, discount: null,
      tareEnabled: false, tare: weight(system === "metric" ? "g" : "oz"), tareMeasure: "measured",
      purgeEnabled: false, purge: weight(system === "metric" ? "g" : "oz"), purgeMeasure: "measured",
      outputs: [blankRow("Steaks", u), blankRow("Fat", u), blankRow("Waste", u)],
    };
  };

  const blankState = () => ({ app: "cut-yield", version: VERSION, system: "us", scope: "combined", packages: [blankPackage("Package 1")] });

  function exampleState() {
    const row = (category, classification, oz, extra = {}) => ({
      id: uid(), category, classification, weight: weight("oz", oz), count: null, measure: "measured", retail: null,
      include: classification === "usable", ...extra,
    });
    const pkg = (name, lb, totalPrice, outputs, purgeOz) => ({
      ...blankPackage(name), purchase: weight("lb", lb), pricingMode: "total", totalPrice, discount: 35,
      purgeEnabled: purgeOz != null, purge: weight("oz", purgeOz), outputs,
    });
    return {
      app: "cut-yield", version: VERSION, system: "us", scope: "combined",
      packages: [
        pkg("Costco strip loin 1", 16.68, 166.63, [
          row("Steaks", "usable", 109.27, { count: 7, retail: 15.99 }),
          row("Roast", "usable", 49.07, { count: 1, retail: 12.99 }),
          row("Small stir-fry", "usable", 13.44, { measure: "estimated", retail: 9.99 }),
          row("Large stir-fry", "usable", 30.42, { measure: "estimated", retail: 11.99 }),
          row("Fat for tallow", "byproduct", 49.8, { retail: 4.99 }),
          row("Unusable trim", "waste", 11, { retail: 0 }),
        ], null),
        pkg("Costco strip loin 2", 16.74, 167.23, [
          row("Steaks", "usable", 140.2, { count: 8, retail: 15.99 }),
          row("Roast", "usable", 40.55, { count: 1, retail: 12.99 }),
          row("Small stir-fry", "usable", 16.96, { measure: "estimated", retail: 9.99 }),
          row("Large stir-fry", "usable", 29.04, { measure: "estimated", retail: 11.99 }),
          row("Fat for tallow", "byproduct", 17, { retail: 4.99 }),
          row("Unusable trim", "waste", 16.08, { retail: 0 }),
        ], 6.47),
      ],
    };
  }

  /* ---------- validation (imports and saved data) ---------- */

  // Returns a clean worksheet built only from known fields, or throws an Error
  // whose message can be shown to the visitor. Also reads files from the earlier
  // pounds-and-ounces versions (1 and 2).
  function validate(raw) {
    const fail = (msg) => { throw new Error(msg); };
    const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
    if (!isObj(raw)) fail("The file is not a Cut Yield worksheet.");
    if (![1, 2, 3].includes(raw.version)) fail("The file is from a version of Cut Yield this page does not understand.");
    if (!Array.isArray(raw.packages) || raw.packages.length < 1) fail("The file has no packages in it.");
    if (raw.packages.length > 50) fail("The file has more than 50 packages.");
    const old = raw.version < 3;

    const ids = new Set();
    const id = (v, where) => {
      if (typeof v !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(v)) fail(`${where} has a missing or malformed id.`);
      if (ids.has(v)) fail(`${where} repeats an id used elsewhere in the file.`);
      ids.add(v);
      return v;
    };
    const num = (v, where) => {
      if (v === null || v === undefined || v === "") return null;
      if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > 1e6) fail(`${where} is not a valid number.`);
      return v;
    };
    const text = (v, max, where) => {
      if (v === undefined || v === null) return "";
      if (typeof v !== "string") fail(`${where} is not text.`);
      return v.slice(0, max);
    };
    const pick = (v, allowed, fallback, where) => {
      if (v === undefined) return fallback;
      if (!allowed.includes(v)) fail(`${where} has a value this page does not recognize.`);
      return v;
    };
    const bool = (v, where) => {
      if (v === undefined) return false;
      if (typeof v !== "boolean") fail(`${where} should be true or false.`);
      return v;
    };
    const wt = (v, where, fallbackUnit) => {
      if (v === undefined || v === null) return weight(fallbackUnit);
      if (!isObj(v)) fail(`${where} is not readable.`);
      return { a: num(v.a, where), b: num(v.b, where), u: pick(v.u, UNITS, fallbackUnit, `${where} unit`) };
    };
    const oldWt = (lb, oz, where) => {
      const a = num(lb, where) || null, b = num(oz, where) || null;
      if (a && b) return weight("lboz", a, b);
      if (b) return weight("oz", b);
      return weight("lb", a);
    };

    const system = old ? "us" : pick(raw.system, SYSTEMS, "us", "The units setting");
    const big = system === "metric" ? "kg" : "lb";
    const small = system === "metric" ? "g" : "oz";

    const packages = raw.packages.map((p, i) => {
      const at = `Package ${i + 1}`;
      if (!isObj(p)) fail(`${at} is not readable.`);
      if (!Array.isArray(p.outputs)) fail(`${at} has no list of cuts.`);
      if (p.outputs.length > 200) fail(`${at} has more than 200 rows.`);
      return {
        id: id(p.id, at),
        name: text(p.name, 120, `${at} name`) || at,
        purchase: old ? oldWt(p.purchaseLb, p.purchaseOz, `${at} weight`) : wt(p.purchase, `${at} weight`, big),
        pricingMode: old ? (pick(p.pricingMode, ["perLb", "total"], "perLb", `${at} pricing`) === "total" ? "total" : "perUnit")
          : pick(p.pricingMode, MODES, "perUnit", `${at} pricing`),
        pricePerUnit: num(old ? p.pricePerLb : p.pricePerUnit, `${at} price`),
        totalPrice: num(p.totalPrice, `${at} price`),
        discount: num(p.discount, `${at} discount`),
        tareEnabled: bool(p.tareEnabled, `${at} tare`),
        tare: old ? oldWt(p.tareLb, p.tareOz, `${at} tare`) : wt(p.tare, `${at} tare`, small),
        tareMeasure: pick(p.tareMeasure, MEASURES, "measured", `${at} tare`),
        purgeEnabled: bool(p.purgeEnabled, `${at} purge`),
        purge: old ? oldWt(p.purgeLb, p.purgeOz, `${at} purge`) : wt(p.purge, `${at} purge`, small),
        purgeMeasure: pick(p.purgeMeasure, MEASURES, "measured", `${at} purge`),
        outputs: p.outputs.map((r, j) => {
          const rat = `${at}, row ${j + 1}`;
          if (!isObj(r)) fail(`${rat} is not readable.`);
          const count = num(r.count, `${rat} piece count`);
          return {
            id: id(r.id, rat),
            category: text(r.category, 80, `${rat} name`),
            classification: pick(r.classification, KINDS, "usable", `${rat} kind`),
            weight: old ? oldWt(r.lb, r.oz, `${rat} weight`) : wt(r.weight, `${rat} weight`, big),
            count: count ? Math.floor(count) : null,
            measure: pick(r.measure, MEASURES, "measured", rat),
            retail: num(r.retail, `${rat} price`),
            include: bool(r.include, rat),
          };
        }),
      };
    });

    let scope = "combined";
    if (raw.scope !== undefined && raw.scope !== "combined") {
      if (typeof raw.scope !== "string" || !packages.some((p) => p.id === raw.scope)) fail("The file points at a package that is not in it.");
      scope = raw.scope;
    }
    return { app: "cut-yield", version: VERSION, system, scope, packages };
  }

  /* ---------- calculations (all in pounds) ---------- */

  function packageMetrics(p) {
    const m = { issues: [] };
    m.purchased = toLb(p.purchase);
    m.tare = p.tareEnabled ? toLb(p.tare) : 0;
    m.purge = p.purgeEnabled ? toLb(p.purge) : 0;
    m.out = 0; m.usable = 0; m.byproduct = 0; m.waste = 0;
    m.selected = 0; m.value = 0; m.priced = 0; m.estimated = 0;
    p.outputs.forEach((r) => {
      const w = toLb(r.weight);
      m.out += w;
      m[r.classification] += w;
      if (r.measure === "estimated") m.estimated += w;
      if (r.include) {
        m.selected += w;
        if (r.retail != null) { m.priced += w; m.value += w * perLb(r.retail); }
      }
    });
    if (p.purgeEnabled && p.purgeMeasure === "estimated") m.estimated += m.purge;
    m.tareEstimated = p.tareEnabled && m.tare > 0 && p.tareMeasure === "estimated";

    const price = p.pricingMode === "total" ? p.totalPrice : p.pricePerUnit;
    m.hasPrice = price != null;
    m.empty = m.purchased === 0 && price == null && p.discount == null && m.out === 0 && m.purge === 0;

    // Starting product
    m.starting = null;
    if (m.purchased > 0) {
      if (m.tare >= m.purchased) m.issues.push(`The packaging tare (${fmtSmall(m.tare)}) is as much as the weight you bought. Check the tare or its unit.`);
      else m.starting = m.purchased - m.tare;
    }

    // Net paid
    m.sticker = null; m.cost = null;
    if (price != null) {
      if (p.pricingMode === "total") m.sticker = price;
      else if (m.purchased > 0) m.sticker = m.purchased * perLb(price);
    }
    if (m.sticker != null) {
      if ((p.discount || 0) > m.sticker + 1e-9) m.issues.push("The discount is more than the sticker price.");
      else m.cost = Math.max(0, m.sticker - (p.discount || 0));
    }

    // Mass balance
    m.missing = m.starting == null ? null : m.starting - m.out - m.purge;
    m.over = m.missing != null && m.missing < -TOL;
    m.gap = m.missing != null && m.missing > TOL;
    if (m.over) m.issues.push(`Your cuts${m.purge > 0 ? " and purge" : ""} add up to ${fmtSmall(m.missing)} more than you started with. Check for a duplicate row, a wrong unit, or the tare.`);
    return m;
  }

  function scopePackages() {
    if (state.scope !== "combined") return state.packages.filter((p) => p.id === state.scope);
    const filled = state.packages.filter((p) => !packageMetrics(p).empty);
    return filled.length ? filled : state.packages;
  }

  function totals(packages) {
    const t = { starting: 0, cost: 0, out: 0, usable: 0, byproduct: 0, waste: 0, purge: 0, selected: 0, value: 0, priced: 0, estimated: 0, missing: 0, costKnown: true, startKnown: true };
    packages.forEach((p) => {
      const m = packageMetrics(p);
      ["out", "usable", "byproduct", "waste", "purge", "selected", "value", "priced", "estimated"].forEach((k) => { t[k] += m[k]; });
      if (m.cost == null) t.costKnown = false; else t.cost += m.cost;
      if (m.starting == null) t.startKnown = false; else t.starting += m.starting;
      if (m.gap) t.missing += m.missing; // overages are reported per package, never netted against gaps
    });
    return t;
  }

  /* ---------- state, saving ---------- */

  let storageOk = true;
  let state = loadSaved();
  const openDetails = new Set();
  let saveTimer;

  function loadSaved() {
    let saved = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
      localStorage.setItem("__cy_probe__", "1");
      localStorage.removeItem("__cy_probe__");
    } catch { storageOk = false; }
    try { return saved ? validate(JSON.parse(saved)) : blankState(); }
    catch { return blankState(); }
  }

  function saveStatus(text) { $("#cySaveStatus").textContent = text; }

  function save() {
    if (!storageOk) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        saveStatus("Saved in this browser. Nothing is sent anywhere.");
      } catch {
        storageOk = false;
        showStorageWarning();
      }
    }, 200);
  }

  function showStorageWarning() {
    saveStatus("This browser is not saving your worksheet (storage is blocked or full). Export it before you close the page.");
  }

  const isPopulated = () => state.packages.length > 1 || state.packages.some((p) => !packageMetrics(p).empty);

  /* ---------- editor rendering (only on structural changes) ---------- */

  const numAttr = (v) => (v == null ? "" : esc(v));
  const numInput = (field, value, extra = "") => `<input type="number" inputmode="decimal" min="0" step="any" data-f="${field}" data-t="num" value="${numAttr(value)}" ${extra}>`;
  const options = (list, current, labels) => list.map((v) => `<option value="${v}" ${v === current ? "selected" : ""}>${labels[v]}</option>`).join("");

  // One weight: a number, a unit, and a second box for ounces when the unit is "lb + oz".
  function weightHtml(key, w, label, placeholder = "") {
    return `<div class="cy-w" data-w="${key}" data-label="${esc(label)}">
      <label class="cy-f cy-wa"><span data-o="wa"></span><input type="number" inputmode="decimal" min="0" step="any" data-k="a" value="${numAttr(w.a)}" placeholder="${placeholder}"></label>
      <label class="cy-f cy-wb" data-o="wb"><span>Ounces</span><input type="number" inputmode="decimal" min="0" step="any" data-k="b" value="${numAttr(w.b)}"></label>
      <label class="cy-f cy-wu"><span>Unit</span><select data-k="u">${options(UNITS, w.u, UNIT_LABEL)}</select></label>
    </div>`;
  }

  function rowHtml(r) {
    return `<div class="cy-cut" data-row="${r.id}">
      <div class="cy-cut-main">
        <label class="cy-f cy-cat"><span>Cut or trimming</span><input type="text" list="cyCategories" maxlength="80" data-f="category" value="${esc(r.category)}" placeholder="e.g. Roast"></label>
        ${weightHtml("weight", r.weight, "Weight")}
        <label class="cy-check cy-inc"><input type="checkbox" data-f="include" ${r.include ? "checked" : ""}><span>Count in cost</span></label>
        <button class="cy-x" type="button" data-act="remove-row">×</button>
      </div>
      <details data-d="${r.id}" ${openDetails.has(r.id) ? "open" : ""}>
        <summary data-o="rowsum"></summary>
        <div class="cy-grid">
          <label class="cy-f"><span>Kind</span><select data-f="classification">${options(KINDS, r.classification, KIND_LABEL)}</select></label>
          <label class="cy-f"><span>Weight was</span><select data-f="measure">${options(MEASURES, r.measure, MEASURE_LABEL)}</select></label>
          <label class="cy-f"><span>Pieces</span><input type="number" inputmode="numeric" min="0" step="1" data-f="count" data-t="int" value="${numAttr(r.count)}"></label>
          <label class="cy-f"><span>Store price ($ per ${unitShort()})</span>${numInput("retail", r.retail)}</label>
        </div>
      </details>
    </div>`;
  }

  function packageHtml(p) {
    const optKey = `${p.id}-opt`;
    const optOpen = openDetails.has(optKey) || p.discount != null || p.tareEnabled || p.purgeEnabled;
    const many = state.packages.length > 1;
    return `<article class="cy-pkg" data-pkg="${p.id}">
      <div class="cy-pkg-head" ${many ? "" : "hidden"}>
        <label class="cy-f"><span>Package name</span><input type="text" maxlength="120" data-f="name" value="${esc(p.name)}"></label>
        <button class="cy-link cy-danger" type="button" data-act="remove-pkg">Remove package</button>
      </div>

      <h3 class="cy-step"><span>1</span>What did you buy?</h3>
      <p class="cy-hint">The weight and price from the label or receipt.</p>
      ${weightHtml("purchase", p.purchase, "Weight of the whole piece", "e.g. 16.5")}
      <div class="cy-grid2">
        <label class="cy-f"><span>The price I have is</span><select data-f="pricingMode">${options(MODES, p.pricingMode, { perUnit: `Per ${unitWord()}`, total: "The total price" })}</select></label>
        <label class="cy-f" data-mode="perUnit"><span>Price per ${unitWord()} ($)</span>${numInput("pricePerUnit", p.pricePerUnit, 'placeholder="e.g. 9.99"')}</label>
        <label class="cy-f" data-mode="total"><span>Total price before any discount ($)</span>${numInput("totalPrice", p.totalPrice, 'placeholder="e.g. 165.00"')}</label>
      </div>
      <p class="cy-paid" data-o="paidline" hidden>You paid <output data-o="paid"></output><span data-o="paidnote"></span></p>
      <div class="cy-issue" data-o="issues" role="status" hidden></div>

      <details class="cy-opt" data-d="${optKey}" ${optOpen ? "open" : ""}>
        <summary>Discount, packaging or purge? (optional)<span data-o="optsum"></span></summary>
        <div class="cy-optbox">
          <label class="cy-f cy-short"><span>Discount ($ off)</span>${numInput("discount", p.discount)}</label>
          <label class="cy-check"><input type="checkbox" data-f="tareEnabled" ${p.tareEnabled ? "checked" : ""}><span>I weighed it in its packaging</span></label>
          <div data-when="tareEnabled">
            <p class="cy-hint">Enter the weight of the empty packaging and it is subtracted. Skip this if you used the net weight printed on the label. A per-${unitWord()} price is applied to the weight entered above, so use the total price if the store charged on net weight.</p>
            <div class="cy-grid2">
              ${weightHtml("tare", p.tare, "Packaging weight (tare)")}
              <label class="cy-f"><span>Tare was</span><select data-f="tareMeasure">${options(MEASURES, p.tareMeasure, MEASURE_LABEL)}</select></label>
            </div>
          </div>
          <label class="cy-check"><input type="checkbox" data-f="purgeEnabled" ${p.purgeEnabled ? "checked" : ""}><span>Record purge (liquid left in the bag)</span></label>
          <div data-when="purgeEnabled">
            <p class="cy-hint">Purge counts in the weight check once. It is never usable yield.</p>
            <div class="cy-grid2">
              ${weightHtml("purge", p.purge, "Purge weight")}
              <label class="cy-f"><span>Purge was</span><select data-f="purgeMeasure">${options(MEASURES, p.purgeMeasure, MEASURE_LABEL)}</select></label>
            </div>
          </div>
        </div>
      </details>

      <h3 class="cy-step"><span>2</span>What did you cut it into?</h3>
      <p class="cy-hint">Weigh each pile and enter its total weight. Rename these rows, remove them, or add your own.
        "Count in cost" marks what you are keeping to eat.</p>
      <div data-o="rows">${p.outputs.map(rowHtml).join("")}</div>
      <button class="cy-btn cy-add-row" type="button" data-act="add-row">Add another cut</button>
    </article>`;
  }

  function renderEditor() {
    $("#cyPackages").innerHTML = state.packages.map(packageHtml).join("");
    $("#cySystem").value = state.system;
  }

  /* ---------- live refresh (never rebuilds inputs, so focus stays put) ---------- */

  function refreshWeight(el, w, subject) {
    const combo = w.u === "lboz";
    const label = el.dataset.label;
    $('[data-o="wa"]', el).textContent = combo ? `${label}: pounds` : label;
    $('[data-o="wb"]', el).hidden = !combo;
    const named = subject ? `${subject} ${label.toLowerCase()}` : label;
    $('[data-k="a"]', el).setAttribute("aria-label", `${named}, ${UNIT_WORD[w.u]}`);
    $('[data-k="b"]', el).setAttribute("aria-label", `${named}, ounces`);
    $('[data-k="u"]', el).setAttribute("aria-label", `${named} unit`);
    if ($('[data-k="u"]', el).value !== w.u) $('[data-k="u"]', el).value = w.u;
  }

  function refreshCards() {
    state.packages.forEach((p) => {
      const card = $(`[data-pkg="${p.id}"]`);
      if (!card) return;
      const m = packageMetrics(p);
      $$("[data-mode]", card).forEach((el) => { el.hidden = el.dataset.mode !== p.pricingMode; });
      $$("[data-when]", card).forEach((el) => { el.hidden = !p[el.dataset.when]; });
      ["purchase", "tare", "purge"].forEach((key) => refreshWeight($(`:scope > [data-w="${key}"], :scope > details [data-w="${key}"]`, card), p[key], ""));

      $('[data-o="paidline"]', card).hidden = m.cost == null;
      $('[data-o="paid"]', card).textContent = m.cost == null ? "" : money(m.cost);
      const notes = [];
      if (m.cost != null && m.starting != null) notes.push(`for ${fmtW(m.starting)}, or ${fmtRate(m.cost / m.starting)} as bought`);
      $('[data-o="paidnote"]', card).textContent = notes.join("");

      const opt = [];
      if (p.discount) opt.push(`${money(p.discount)} off`);
      if (p.tareEnabled && m.tare > 0) opt.push(`tare ${fmtSmall(m.tare)}`);
      if (p.purgeEnabled && m.purge > 0) opt.push(`purge ${fmtSmall(m.purge)}`);
      $('[data-o="optsum"]', card).textContent = opt.length ? ` ${opt.join(", ")}` : "";

      const issues = $('[data-o="issues"]', card);
      issues.hidden = !m.issues.length;
      const html = m.issues.length ? `<ul>${m.issues.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : "";
      if (issues.innerHTML !== html) issues.innerHTML = html;

      p.outputs.forEach((r) => {
        const rowEl = $(`[data-row="${r.id}"]`, card);
        if (!rowEl) return;
        const label = r.category.trim() || "unnamed row";
        const bits = [KIND_LABEL[r.classification].toLowerCase()];
        if (r.measure === "estimated") bits.push("estimated");
        if (r.count) bits.push(`${r.count} ${r.count === 1 ? "piece" : "pieces"}`);
        if (r.retail != null) bits.push(`${money(r.retail)}/${unitShort()} at the store`);
        $('[data-o="rowsum"]', rowEl).textContent = `Options: ${bits.join(", ")}`;
        rowEl.dataset.kind = r.classification;
        refreshWeight($('[data-w="weight"]', rowEl), r.weight, label);
        $('[data-act="remove-row"]', rowEl).setAttribute("aria-label", `Remove ${label}`);
        $('[data-f="include"]', rowEl).setAttribute("aria-label", `Count ${label} toward cost per ${unitWord()}`);
        $('[data-f="include"]', rowEl).checked = r.include;
        $('[data-f="classification"]', rowEl).value = r.classification;
      });
    });
  }

  function renderScope() {
    const sel = $("#cyScope");
    const html = `<option value="combined">All ${state.packages.length} packages combined</option>` +
      state.packages.map((p) => `<option value="${p.id}">${esc(p.name || "Unnamed package")}</option>`).join("");
    if (sel.innerHTML !== html) sel.innerHTML = html;
    sel.value = state.scope;
    $("#cyScopeField").hidden = state.packages.length < 2;
  }

  /* ---------- results ---------- */

  function todoHtml(packages, t) {
    const steps = [
      [t.startKnown, "The weight of what you bought", "step 1"],
      [t.costKnown, "What you paid for it", "step 1"],
      [t.out > TOL, "The weight of at least one cut", "step 2"],
    ];
    const done = steps.filter((s) => s[0]).length;
    if (done === steps.length) return "";
    const who = packages.length > 1 ? " for every package" : "";
    return `<div class="cy-todo">
      <h3>${done === 0 ? "Your numbers will appear here" : done === 2 ? "One more thing and you have your numbers" : "Nice start. Two more to go"}</h3>
      <p>${done === 0 ? `Fill in three things above${who} and this turns into your yield and your real cost per ${unitWord()}:` : `Still needed${who}:`}</p>
      <ul>${steps.map(([ok, label, where]) => `<li class="${ok ? "cy-done" : ""}"><span aria-hidden="true">${ok ? "✓" : "○"}</span> ${ok ? `<span class="cy-sr">Done: </span>` : ""}${label}${ok ? "" : ` <span class="cy-tag">(${where})</span>`}</li>`).join("")}</ul>
    </div>`;
  }

  function stat(label, big, note) {
    return `<div class="cy-stat"><dt>${label}</dt><dd><div class="cy-big">${big}</div><div class="cy-note">${note}</div></dd></div>`;
  }

  function statItems(t) {
    const stat = (label, big, note) => [label, big, note];
    const paid = stat("You paid", t.costKnown ? money(t.cost) : "—",
      t.costKnown ? (t.startKnown ? `for ${fmtW(t.starting)} of starting product` : "") : "Add the price in step 1");

    let effNote = `${fmtW(t.selected)} counted`;
    if (t.selected <= TOL) effNote = "Nothing is counted yet. Tick \"Count in cost\" on the rows you are keeping.";
    else if (!t.costKnown) effNote = "Shows once the price is entered";
    const eff = stat(`Real cost per ${unitWord()} kept`, t.costKnown && t.selected > TOL ? fmtRate(t.cost / t.selected) : "—", effNote);

    const yieldStat = stat("Usable yield", t.startKnown && t.starting > 0 ? `${fix(t.usable / t.starting * 100, 1)}%` : "—",
      t.startKnown ? `${fmtW(t.usable)} usable of ${fmtW(t.starting)}` : "Add the purchase weight in step 1");

    let valBig = "—", valNote = "";
    if (t.selected <= TOL) valNote = "Nothing is counted yet";
    else if (t.priced <= TOL) valNote = "Optional: open a row's options and add the store price to see what you saved";
    else {
      valBig = money(t.value);
      const diff = t.costKnown ? t.value - t.cost : null;
      const diffText = diff == null ? "" : diff >= 0 ? `${money(diff)} saved versus buying it cut` : `${money(-diff)} more than buying it cut`;
      if (t.priced < t.selected - TOL) valNote = `Incomplete estimate: only ${fmtW(t.priced)} of ${fmtW(t.selected)} counted has a store price.${diffText ? ` On that basis, ${diffText}.` : ""}`;
      else valNote = diffText || "Enter the price to see savings";
    }
    const val = stat("Value at store prices", valBig, valNote);
    return [paid, eff, yieldStat, val];
  }

  function statsHtml(packages, t) {
    return `<dl class="cy-stats">${statItems(t).map((x) => stat(x[0], x[1], x[2])).join("")}</dl>`;
  }

  function barParts(t) {
    const base = Math.max(t.starting || 0, t.out + t.purge + t.missing);
    const parts = [
      ["cy-usable", "Usable", t.usable], ["cy-byproduct", "Byproducts", t.byproduct], ["cy-waste", "Waste", t.waste],
      ["cy-purge", "Purge", t.purge], ["cy-missing", "Unaccounted", t.missing],
    ].filter((x) => x[2] > TOL);
    return { base, parts };
  }

  function barHtml(name, t, verdict) {
    const { base, parts } = barParts(t);
    if (base <= 0) return "";
    const pct = (v) => fix(v / base * 100, 1);
    const describe = parts.map(([, label, v]) => `${label} ${fmtW(v)}, ${pct(v)} percent`).join("; ");
    return `<div class="cy-bal">
      <div class="cy-bal-top"><strong>${esc(name)}</strong><span>${t.starting ? `${fmtW(t.starting)} starting product` : "purchase weight not entered"}</span></div>
      <div class="cy-bar" role="img" aria-label="${esc(`${name}: ${describe || "no weights yet"}`)}">${parts.map(([cls, , v]) => `<i class="${cls}" style="width:${(v / base * 100).toFixed(3)}%"></i>`).join("")}</div>
      <ul class="cy-legend">${parts.map(([cls, label, v]) => `<li><i class="${cls}"></i>${label} <b>${fmtPart(v)}</b> (${pct(v)}%)</li>`).join("")}</ul>
      ${verdict || ""}
    </div>`;
  }

  function verdict(p) {
    const m = packageMetrics(p);
    const est = [];
    if (m.estimated > TOL) est.push(`Includes ${fmtSmall(m.estimated)} of estimated weight.`);
    if (m.tareEstimated) est.push("Starting product uses an estimated tare.");
    const note = est.join(" ");
    if (m.missing == null) return { text: "Add the purchase weight to check that everything adds up.", note };
    if (m.over) return { text: `${fmtSmall(m.missing)} over: the cuts weigh more than the starting product.`, note, bad: true };
    if (m.gap) return { text: `${fmtSmall(m.missing)} unaccounted for.`, hint: " Weigh what is missing, or record an estimate.", note };
    return { text: "Every bit is accounted for.", note };
  }

  function verdictHtml(p) {
    const v = verdict(p);
    return `<p class="cy-verdict${v.bad ? " cy-bad" : ""}">${v.text}${v.hint || ""}${v.note ? ` <span class="cy-note">${v.note}</span>` : ""}</p>`;
  }

  function packageBarTotals(p) {
    const m = packageMetrics(p);
    return { starting: m.starting, out: m.out, usable: m.usable, byproduct: m.byproduct, waste: m.waste, purge: m.purge, missing: m.gap ? m.missing : 0 };
  }

  function whereHtml(packages, t) {
    let html = "";
    if (packages.length > 1) {
      html += barHtml("All packages combined", { ...t, starting: t.startKnown ? t.starting : 0 },
        `<p class="cy-verdict"><span class="cy-note">Gaps and overages are listed for each package below, so one cannot hide the other.</span></p>`);
    }
    packages.forEach((p) => { html += barHtml(packages.length > 1 ? p.name || "Unnamed package" : "Your breakdown", packageBarTotals(p), verdictHtml(p)); });
    return html ? `<h3 class="cy-sub">Where the weight went</h3>${html}` : "";
  }

  function compareHtml(packages) {
    if (packages.length < 2) return "";
    const rows = packages.map((p) => {
      const m = packageMetrics(p);
      const bal = m.missing == null ? "—" : m.over ? `${fmtSmall(m.missing)} over` : m.gap ? `${fmtSmall(m.missing)} unaccounted` : "Balanced";
      return `<tr><td>${esc(p.name)}</td><td>${m.cost == null ? "—" : money(m.cost)}</td><td>${m.starting == null ? "—" : fmtW(m.starting)}</td>
        <td>${m.starting ? `${fix(m.usable / m.starting * 100, 1)}%` : "—"}</td>
        <td>${m.cost != null && m.selected > TOL ? fmtRate(m.cost / m.selected) : "—"}</td><td>${bal}</td></tr>`;
    }).join("");
    return `<h3 class="cy-sub">Package comparison</h3><div class="cy-scroll"><table class="cy-table">
      <thead><tr><th scope="col">Package</th><th scope="col">Paid</th><th scope="col">Starting</th><th scope="col">Usable yield</th><th scope="col">Cost per ${unitShort()} kept</th><th scope="col">Weight check</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`;
  }

  function categoryGroups(packages) {
    const groups = new Map();
    const add = (name, kind, w, r) => {
      const key = `${name.trim().toLowerCase()}|${kind}`;
      if (!groups.has(key)) groups.set(key, { name: name.trim() || "Unnamed", kind, total: 0, selected: 0, priced: 0, value: 0, count: 0, est: false });
      const g = groups.get(key);
      g.total += w; g.count += r.count || 0; g.est = g.est || r.measure === "estimated";
      if (r.include) { g.selected += w; if (r.retail != null) { g.priced += w; g.value += w * perLb(r.retail); } }
    };
    packages.forEach((p) => {
      p.outputs.forEach((r) => { const w = toLb(r.weight); if (w > 0) add(r.category, KIND_LABEL[r.classification], w, r); });
      const purge = p.purgeEnabled ? toLb(p.purge) : 0;
      if (purge > 0) add("Purge", "Loss", purge, { measure: p.purgeMeasure, include: false });
    });
    return [...groups.values()].sort((a, b) => b.total - a.total);
  }

  function detailHtml(packages) {
    const list = categoryGroups(packages);
    if (!list.length) return "";
    const valueCell = (g) => {
      if (g.selected <= TOL) return "—";
      if (g.priced <= TOL) return `<span class="cy-tag">no price</span>`;
      return money(g.value) + (g.priced < g.selected - TOL ? ` <span class="cy-tag">partly priced</span>` : "");
    };
    const sum = (k) => list.reduce((s, g) => s + g[k], 0);
    const pieces = sum("count");
    return `<h3 class="cy-sub">By category</h3><div class="cy-scroll"><table class="cy-table">
      <thead><tr><th scope="col">Category</th><th scope="col">Kind</th><th scope="col">Weight</th><th scope="col">Counted in cost</th><th scope="col">Pieces</th><th scope="col">Store value</th></tr></thead>
      <tbody>${list.map((g) => `<tr><td>${esc(g.name)}${g.est ? ` <span class="cy-tag">estimated</span>` : ""}</td><td>${g.kind}</td><td>${fmtW(g.total)}</td><td>${g.selected > TOL ? fmtW(g.selected) : "—"}</td><td>${g.count || "—"}</td><td>${valueCell(g)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>Total recorded</td><td></td><td>${fmtW(sum("total"))}</td><td>${fmtW(sum("selected"))}</td><td>${pieces || "—"}</td><td>${sum("priced") > TOL ? money(sum("value")) : "—"}</td></tr></tfoot>
    </table></div>`;
  }

  function renderResults() {
    const packages = scopePackages();
    const t = totals(packages);
    const ready = t.out > TOL && (t.costKnown || t.startKnown);
    $("#cyControls").hidden = !ready;
    $("#cyShare").hidden = !ready;
    $("#cyResults").innerHTML = todoHtml(packages, t) + (ready
      ? statsHtml(packages, t) + whereHtml(packages, t) + (state.scope === "combined" ? compareHtml(packages) : "") + detailHtml(packages)
      : "");
  }

  function refresh() { refreshCards(); renderScope(); renderResults(); save(); }
  function rebuild() { renderEditor(); refresh(); }

  /* ---------- dialogs and messages ---------- */

  function toast(message, ms = 3200) {
    const el = $("#cyToast");
    el.textContent = message;
    el.classList.add("cy-show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("cy-show"), ms);
  }

  // buttons: [{ label, value, primary?, run? }]. A button with `run` does its job and leaves the dialog open.
  function ask(title, body, buttons) {
    const dlg = $("#cyDialog");
    if (typeof dlg.showModal !== "function") {
      return Promise.resolve(window.confirm(`${title}\n\n${body}`) ? buttons.find((b) => b.primary).value : null);
    }
    return new Promise((resolve) => {
      $("#cyDialogTitle").textContent = title;
      $("#cyDialogBody").textContent = body;
      const box = $("#cyDialogActions");
      box.innerHTML = "";
      let answer = null;
      buttons.forEach((b) => {
        const el = document.createElement("button");
        el.type = "button";
        el.className = `cy-btn${b.primary ? " cy-primary" : ""}`;
        el.textContent = b.label;
        el.addEventListener("click", () => { if (b.run) { b.run(); return; } answer = b.value; dlg.close(); });
        box.append(el);
      });
      dlg.addEventListener("close", () => resolve(answer), { once: true });
      dlg.showModal();
    });
  }

  async function replaceWorksheet(next, done) {
    if (isPopulated()) {
      const ok = await ask("Replace this worksheet?", "What you have entered will be replaced. Export it first if you want to keep a copy.", [
        { label: "Cancel", value: null },
        { label: "Export first", run: exportJson },
        { label: "Replace", value: true, primary: true },
      ]);
      if (!ok) return false;
    }
    state = next;
    openDetails.clear();
    rebuild();
    toast(done);
    return true;
  }

  /* ---------- files ---------- */

  function download(filename, contents, type) {
    const url = URL.createObjectURL(new Blob([contents], { type }));
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportJson() {
    download(`cut-yield-${today()}.json`, JSON.stringify(state, null, 2), "application/json");
  }

  // Free text is quoted, and anything a spreadsheet could read as a formula gets a leading apostrophe.
  const csvText = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csvNum = (v) => (v == null ? "" : String(Math.round(v * 10000) / 10000));

  function buildCsv() {
    const head = ["Package", "Row", "Kind", "Weight (lb)", "Weight (oz)", "Weight (kg)", "Pieces", "Measured or estimated", "Counted in cost", `Store price per ${unitShort()}`, "Store value"];
    const lines = [head.map(csvText).join(",")];
    scopePackages().forEach((p) => {
      const m = packageMetrics(p);
      const line = (name, kind, w, pieces, measure, counted, retail, value) =>
        lines.push([csvText(p.name), csvText(name), csvText(kind), csvNum(w), csvNum(w == null ? null : w * 16), csvNum(w == null ? null : w / LB_PER_KG),
          csvNum(pieces), csvText(measure), csvText(counted), csvNum(retail), csvNum(value)].join(","));
      p.outputs.forEach((r) => {
        const w = toLb(r.weight);
        line(r.category, KIND_LABEL[r.classification], w, r.count, r.measure, r.include ? "Yes" : "No", r.retail, r.include && r.retail != null ? w * perLb(r.retail) : null);
      });
      if (m.purge > 0) line("Purge", "Loss", m.purge, null, p.purgeMeasure, "No", null, null);
      if (m.gap) line("Unaccounted", "Gap", m.missing, null, "", "No", null, null);
      if (m.over) line("Overage (cuts exceed starting product)", "Overage", -m.missing, null, "", "No", null, null);
      line("Starting product", "Summary", m.starting, null, m.tareEstimated ? "estimated" : "", "", null, null);
      line("Paid ($)", "Summary", null, null, "", "", null, m.cost);
    });
    return lines.join("\r\n");
  }

  /* ---------- results as an image ---------- */

  // Draws the current results as a tall, phone-first card. Always the light palette so it reads well anywhere.
  const IMG = {
    paper: "#f7f2e8", card: "#efe7d8", ink: "#261d15", muted: "#5f5143", chili: "#b2412a", line: "#d9ccb4",
    Usable: ["#4f7a45", "#86a876", "#2f5a30", "#aec79f", "#6b9160", "#c9dcbc"],
    Byproduct: ["#d39428", "#e9bd6a", "#a96f14", "#f0d39a"],
    Waste: ["#8d8172", "#b5ab9b", "#6a6054"],
    Loss: ["#7f97a6"], Gap: ["#e3a99a"],
    kinds: { "cy-usable": "#4f7a45", "cy-byproduct": "#d39428", "cy-waste": "#8d8172", "cy-purge": "#7f97a6", "cy-missing": "#e3a99a" },
  };

  function drawResults(c, W) {
    const packages = scopePackages();
    const t = totals(packages);
    const P = 60, IN = W - P * 2;
    const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
    const SANS = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    const text = (str, x, y, font, color, align = "left") => { c.font = font; c.fillStyle = color; c.textAlign = align; c.textBaseline = "alphabetic"; c.fillText(str, x, y); };
    const fit = (str, maxW, font) => { // shorten with an ellipsis until it fits
      c.font = font;
      let out = String(str);
      while (out.length > 1 && c.measureText(out).width > maxW) out = `${out.slice(0, -2).trimEnd()}…`;
      return out;
    };
    const wrap = (str, x, y, maxW, lineH, font, color, maxLines = 4, align = "left") => {
      c.font = font; c.fillStyle = color; c.textAlign = align; c.textBaseline = "alphabetic";
      const lines = [];
      let line = "";
      for (const word of String(str).split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (line && c.measureText(next).width > maxW) { lines.push(line); line = word; } else line = next;
      }
      if (line) lines.push(line);
      lines.slice(0, maxLines).forEach((l, i) => { c.fillText(i === maxLines - 1 && lines.length > maxLines ? `${l}…` : l, x, y); y += lineH; });
      return y;
    };
    const rule = (y) => { c.fillStyle = IMG.line; c.fillRect(P, y, IN, 3); };
    // slices: [{ value, color }]. Leaves a small gap between slices.
    const donut = (cx, cy, r, thick, slices) => {
      const total = slices.reduce((sum, x) => sum + x.value, 0);
      c.lineWidth = thick; c.lineCap = "butt";
      c.strokeStyle = IMG.line; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
      if (total <= 0) return;
      const gap = slices.length > 1 ? 0.022 : 0;
      let at = -Math.PI / 2;
      slices.forEach((sl) => {
        const sweep = sl.value / total * Math.PI * 2;
        if (sweep > gap) { c.strokeStyle = sl.color; c.beginPath(); c.arc(cx, cy, r, at + gap / 2, at + sweep - gap / 2); c.stroke(); }
        at += sweep;
      });
    };

    c.fillStyle = IMG.paper; c.fillRect(0, 0, W, 20000);

    // Heading
    let y = P + 24;
    text("CUT YIELD  ·  BEEF BREAKDOWN", P, y, `700 27px ${SANS}`, IMG.chili);
    const many = packages.length > 1;
    const named = !many && !/^Package \d+$/.test(packages[0].name.trim()) && packages[0].name.trim();
    y = wrap(many ? `${packages.length} packages combined` : named || "My beef breakdown", P, y + 92, IN, 84, `600 76px ${SERIF}`, IMG.ink, 2);
    text(new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }), P, y - 22, `400 31px ${SANS}`, IMG.muted);
    y += 26;

    // Four headline numbers, two by two
    const items = statItems(t);
    const colW = IN / 2;
    for (let row = 0; row < 2; row += 1) {
      rule(y);
      let bottom = y;
      for (let col = 0; col < 2; col += 1) {
        const [label, bigText, note] = items[row * 2 + col];
        const x = P + colW * col + (col ? 30 : 0);
        text(label, x, y + 62, `400 31px ${SANS}`, IMG.muted);
        text(bigText, x, y + 150, `600 ${bigText.length > 9 ? 70 : 84}px ${SERIF}`, IMG.ink);
        bottom = Math.max(bottom, wrap(note, x, y + 200, colW - 50, 38, `400 28px ${SANS}`, IMG.muted, 4));
      }
      c.fillStyle = IMG.line; c.fillRect(P + colW, y + 24, 3, bottom - y - 34);
      y = bottom + 6;
    }
    rule(y); y += 86;

    // What you got, by category: one donut, then a big row per category
    const groups = categoryGroups(packages).map((g) => ({ ...g }));
    if (t.missing > TOL) groups.push({ name: "Unaccounted", kind: "Gap", total: t.missing, selected: 0, priced: 0, value: 0, count: 0 });
    const used = {};
    groups.forEach((g) => { const list = IMG[g.kind] || IMG.Waste; used[g.kind] = (used[g.kind] || 0) + 1; g.color = list[(used[g.kind] - 1) % list.length]; });
    const base = Math.max(t.startKnown ? t.starting : 0, groups.reduce((sum, g) => sum + g.total, 0));

    text("What you got", P, y, `600 50px ${SERIF}`, IMG.ink); y += 40;
    const R = 190, cx = W / 2, cy = y + R + 44;
    donut(cx, cy, R, 84, groups.map((g) => ({ value: g.total, color: g.color })));
    if (t.startKnown && t.starting > 0) {
      text(`${fix(t.usable / t.starting * 100, 0)}%`, cx, cy + 14, `600 84px ${SERIF}`, IMG.ink, "center");
      text("usable", cx, cy + 58, `400 30px ${SANS}`, IMG.muted, "center");
    }
    y = cy + R + 44 + 62;

    const shown = groups.slice(0, 10);
    const rest = groups.slice(10);
    if (rest.length) shown.push({ name: `${rest.length} more`, kind: "", total: rest.reduce((sum, g) => sum + g.total, 0), color: IMG.line, selected: 0, priced: 0, count: 0 });
    shown.forEach((g) => {
      c.fillStyle = g.color; c.beginPath();
      if (c.roundRect) c.roundRect(P, y - 34, 40, 40, 8); else c.rect(P, y - 34, 40, 40);
      c.fill();
      const wt = fmtPart(g.total);
      c.font = `600 44px ${SERIF}`;
      const wtW = c.measureText(wt).width;
      text(fit(`${g.name}${g.est ? " (est.)" : ""}`, IN - 62 - wtW - 30, `600 42px ${SANS}`), P + 62, y, `600 42px ${SANS}`, IMG.ink);
      text(wt, W - P, y, `600 44px ${SERIF}`, IMG.ink, "right");
      const bits = [];
      if (base > 0) bits.push(`${fix(g.total / base * 100, 1)}% of the total`);
      if (g.kind && g.kind !== "Gap") bits.push(g.kind.toLowerCase());
      if (g.count) bits.push(`${g.count} ${g.count === 1 ? "piece" : "pieces"}`);
      if (g.selected > TOL && g.priced > TOL) bits.push(`${money(g.value)} at the store`);
      text(fit(bits.join("  ·  "), IN - 62, `400 29px ${SANS}`), P + 62, y + 46, `400 29px ${SANS}`, IMG.muted);
      y += 76; c.fillStyle = IMG.line; c.fillRect(P + 62, y, IN - 62, 2); y += 66;
    });
    y -= 10;

    // One small donut per package when there are a few
    if (many && packages.length <= 4) {
      rule(y); y += 86;
      text("By package", P, y, `600 50px ${SERIF}`, IMG.ink); y += 50;
      const perRow = 2, cellW = IN / perRow, r = 78;
      packages.forEach((p, i) => {
        const m = packageMetrics(p);
        const col = i % perRow;
        const x = P + cellW * col, top = y + Math.floor(i / perRow) * 250;
        const { parts } = barParts(packageBarTotals(p));
        donut(x + r + 20, top + r + 20, r, 38, parts.map(([cls, , v]) => ({ value: v, color: IMG.kinds[cls] })));
        if (m.starting) text(`${fix(m.usable / m.starting * 100, 0)}%`, x + r + 20, top + r + 32, `600 38px ${SERIF}`, IMG.ink, "center");
        const tx = x + r * 2 + 54, tw = cellW - r * 2 - 70;
        const ty = wrap(p.name || "Unnamed package", tx, top + 62, tw, 40, `600 32px ${SANS}`, IMG.ink, 2);
        if (m.cost != null && m.selected > TOL) text(fit(`${fmtRate(m.cost / m.selected)} kept`, tw, `400 29px ${SANS}`), tx, ty + 6, `400 29px ${SANS}`, IMG.muted);
        if (m.cost != null) text(fit(`${money(m.cost)} paid`, tw, `400 29px ${SANS}`), tx, ty + 44, `400 29px ${SANS}`, IMG.muted);
      });
      y += Math.ceil(packages.length / perRow) * 250 + 10;
    }

    // Footer
    y += 10;
    c.fillStyle = IMG.card; c.fillRect(0, y, W, 150);
    text("Made with Cut Yield", P, y + 66, `600 34px ${SERIF}`, IMG.ink);
    text("bobsnoodlefactory.com/tools/cut-yield", P, y + 112, `400 30px ${SANS}`, IMG.chili);
    return y + 150;
  }

  function resultsCanvas() {
    const W = 1080;
    const probe = document.createElement("canvas");
    probe.width = 1; probe.height = 1;
    const H = Math.ceil(drawResults(probe.getContext("2d"), W)); // first pass only measures the height
    const S = Math.min(2, Math.sqrt(15e6 / (W * H))); // stay under phone canvas size limits
    const out = document.createElement("canvas");
    out.width = Math.round(W * S); out.height = Math.round(H * S);
    const c = out.getContext("2d");
    c.scale(S, S);
    drawResults(c, W);
    return out;
  }

  function saveImage() {
    const name = `cut-yield-${today()}.png`;
    resultsCanvas().toBlob(async (blob) => {
      if (!blob) { toast("This browser could not make the image."); return; }
      // On phones and tablets, hand it to the share sheet (save to Photos, message it). Otherwise download.
      try {
        const file = new File([blob], name, { type: "image/png" });
        if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "Cut Yield" });
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return; // visitor closed the share sheet
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = name;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Image saved");
    }, "image/png");
  }

  async function importFile(file) {
    let next;
    try {
      if (file.size > 1024 * 1024) throw new Error("The file is too large to be a Cut Yield worksheet.");
      let parsed;
      try { parsed = JSON.parse(await file.text()); }
      catch { throw new Error("The file is not valid JSON. Choose a file exported from Cut Yield."); }
      next = validate(parsed);
    } catch (err) {
      toast(`Import stopped, your worksheet is unchanged. ${err.message}`, 9000);
      return;
    }
    await replaceWorksheet(next, "Worksheet imported");
  }

  /* ---------- events ---------- */

  const packagesEl = $("#cyPackages");
  const findPkg = (el) => state.packages.find((p) => p.id === el.closest("[data-pkg]")?.dataset.pkg);

  function readField(el) {
    const p = findPkg(el);
    if (!p) return null;
    const rowEl = el.closest("[data-row]");
    const target = rowEl ? p.outputs.find((r) => r.id === rowEl.dataset.row) : p;
    if (!target) return null;
    if (el.dataset.k) { // part of a weight
      const w = target[el.closest("[data-w]").dataset.w];
      const k = el.dataset.k;
      if (k === "u") { if (UNITS.includes(el.value)) w.u = el.value; }
      else w[k] = parseNum(el.value);
      return { p, target, field: "weight", key: k, isRow: !!rowEl };
    }
    const field = el.dataset.f;
    if (el.type === "checkbox") target[field] = el.checked;
    else if (el.dataset.t === "num") target[field] = parseNum(el.value);
    else if (el.dataset.t === "int") { const v = parseNum(el.value); target[field] = v ? Math.floor(v) : null; }
    else target[field] = el.value;
    return { p, target, field, isRow: !!rowEl };
  }

  packagesEl.addEventListener("input", (e) => {
    if (!e.target.matches("[data-f], [data-k]") || e.target.tagName === "SELECT") return;
    readField(e.target);
    refresh();
  });

  packagesEl.addEventListener("change", (e) => {
    if (!e.target.matches("[data-f], [data-k]")) return;
    const hit = readField(e.target);
    if (hit && hit.isRow && hit.field === "category") {
      const kind = CATEGORY_KIND[hit.target.category.trim().toLowerCase()];
      if (kind) { hit.target.classification = kind; hit.target.include = kind === "usable"; }
    }
    // Picking a unit on one cut carries to the package's other cuts that are still empty.
    if (hit && hit.isRow && hit.key === "u") {
      hit.p.outputs.forEach((r) => { if (r !== hit.target && isBlank(r.weight) && r.weight.a == null && r.weight.b == null) r.weight.u = hit.target.weight.u; });
    }
    refresh();
  });

  packagesEl.addEventListener("toggle", (e) => {
    const key = e.target.dataset?.d;
    if (!key) return;
    if (e.target.open) openDetails.add(key); else openDetails.delete(key);
  }, true);

  packagesEl.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const p = findPkg(btn);
    if (!p) return;
    if (btn.dataset.act === "add-row") {
      const last = p.outputs[p.outputs.length - 1];
      const row = blankRow("", last ? last.weight.u : metric() ? "kg" : "lb");
      p.outputs.push(row);
      $('[data-o="rows"]', btn.closest("[data-pkg]")).insertAdjacentHTML("beforeend", rowHtml(row));
      refresh();
      $(`[data-row="${row.id}"] [data-f="category"]`).focus();
    }
    if (btn.dataset.act === "remove-row") {
      const rowEl = btn.closest("[data-row]");
      p.outputs = p.outputs.filter((r) => r.id !== rowEl.dataset.row);
      const card = rowEl.closest("[data-pkg]");
      rowEl.remove();
      refresh();
      $('[data-act="add-row"]', card).focus();
    }
    if (btn.dataset.act === "remove-pkg") {
      if (!packageMetrics(p).empty) {
        const ok = await ask(`Remove ${p.name}?`, "Its purchase and all of its rows will be removed.", [
          { label: "Cancel", value: null }, { label: "Remove", value: true, primary: true },
        ]);
        if (!ok) return;
      }
      state.packages = state.packages.filter((x) => x.id !== p.id);
      if (state.scope === p.id) state.scope = "combined";
      rebuild();
      $("#cyAddPackage").focus();
    }
  });

  $("#cyAddPackage").addEventListener("click", () => {
    const p = blankPackage(`Package ${state.packages.length + 1}`, state.system);
    state.packages.push(p);
    rebuild();
    $(`[data-pkg="${p.id}"] [data-f="name"]`).focus();
  });

  $("#cySystem").addEventListener("change", (e) => {
    if (!SYSTEMS.includes(e.target.value)) return;
    state.system = e.target.value;
    // Weights not filled in yet switch to the new system's units. Filled-in weights keep theirs.
    const swap = metric() ? { lb: "kg", lboz: "kg", oz: "g" } : { kg: "lb", g: "oz" };
    const flip = (w) => { if (w.a == null && w.b == null && swap[w.u]) w.u = swap[w.u]; };
    state.packages.forEach((p) => { flip(p.purchase); flip(p.tare); flip(p.purge); p.outputs.forEach((r) => flip(r.weight)); });
    rebuild();
    if (isPopulated()) toast(`Results and prices are now per ${unitWord()}. Check any prices you already entered.`, 6000);
  });

  $("#cyScope").addEventListener("change", (e) => { state.scope = e.target.value; renderResults(); save(); });

  $(".cy-presets").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-preset]");
    if (!btn) return;
    const preset = btn.dataset.preset;
    const targets = state.scope === "combined" ? state.packages : state.packages.filter((p) => p.id === state.scope);
    targets.forEach((p) => p.outputs.forEach((r) => {
      const name = r.category.toLowerCase();
      if (preset === "usable") r.include = r.classification === "usable";
      if (preset === "usable-byproduct") r.include = r.classification !== "waste";
      if (preset === "steaks-roasts") r.include = name.includes("steak") || name.includes("roast");
      if (preset === "steaks") r.include = name.includes("steak");
      if (preset === "none") r.include = false;
    }));
    refresh();
    toast(`${btn.textContent} applied${state.packages.length > 1 ? ` to ${state.scope === "combined" ? "all packages" : targets[0].name}` : ""}`);
  });

  $("#cyExample").addEventListener("click", () => replaceWorksheet(exampleState(), "Example loaded. Change anything to see how it works."));
  $("#cyExport").addEventListener("click", exportJson);
  $("#cyImage").addEventListener("click", saveImage);
  $("#cyCsv").addEventListener("click", () => download(`cut-yield-results-${today()}.csv`, buildCsv(), "text/csv"));
  $("#cyImport").addEventListener("click", () => $("#cyImportFile").click());
  $("#cyImportFile").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (file) await importFile(file);
  });

  $("#cyReset").addEventListener("click", async () => {
    const ok = await ask("Start over?", "This clears the worksheet saved in this browser. Export it first if you want to keep a copy.", [
      { label: "Cancel", value: null },
      { label: "Export first", run: exportJson },
      { label: "Clear everything", value: true, primary: true },
    ]);
    if (!ok) return;
    try { localStorage.removeItem(STORAGE_KEY); } catch { /* storage unavailable */ }
    state = blankState();
    openDetails.clear();
    rebuild();
    toast("Fresh worksheet ready");
  });

  /* ---------- start ---------- */

  rebuild();
  if (storageOk) saveStatus("Your worksheet saves in this browser as you type. Nothing is sent anywhere.");
  else showStorageWarning();

  // For automated checks only.
  window.__cutYield = { validate, buildCsv, getState: () => state };
})();
