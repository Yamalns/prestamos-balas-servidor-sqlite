// test/aprobacion-tramos.test.js — El desplegable de Aprobación ya no
// elige el nivel sino el tramo por monto (decisión de Yamal,
// 2026-12-08), como los cuadritos de la calculadora:
//   Tramo 1: Crédito nuevo / Crédito malo — Bs 1 a 700 — 8% mensual
//   Tramo 2: Bs 701 a 2.500 — 7% mensual
//   Tramo 3: Bs 2.501 a 5.000 — 5,5% mensual
// Al elegir un tramo, el monto aprobado salta a su tope (700 / 2.500 /
// 5.000); si el monto cambia a mano, el tramo sigue al monto.
//
// El nivel (Bueno/Regular/Malo) sigue existiendo y NO se rompe: el
// tramo lo implica 1:1 (tramo 1 → Malo, tramo 2 → Regular, tramo 3 →
// Bueno) y se sigue guardando en el registro (nv) y mostrando en la
// planilla, el historial y el mensaje de WhatsApp. Las reglas del
// nivel siguen vivas: en el tramo 1 (Malo) el garante es obligatorio
// y el plazo máximo es de 3 meses. PERFILES sigue como fallback de
// tasa para préstamos viejos sin ti/tc (sus tasas no se tocan; solo
// su tope de Malo pasó de Bs 1.000 a Bs 700, el tope del tramo 1).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

// --- Funciones puras del bloque de reglas ------------------------------

const inicio = html.indexOf("var PERFILES = {");
const fin = html.indexOf("/* == fin reglas de crédito == */");
assert.ok(inicio !== -1 && fin > inicio, "no se encontró el bloque de reglas de crédito");
const trozo = html.slice(inicio, fin);

const { pbNivelDeTramo, erroresDeTramo, pbTramoPara, PERFILES } = new Function(
  trozo +
    "\nreturn { pbNivelDeTramo, erroresDeTramo, pbTramoPara, PERFILES };"
)();

test("pbNivelDeTramo: el tramo implica el nivel 1:1", () => {
  assert.equal(pbNivelDeTramo(700), "malo");
  assert.equal(pbNivelDeTramo("700"), "malo");
  assert.equal(pbNivelDeTramo(2500), "regular");
  assert.equal(pbNivelDeTramo("2500"), "regular");
  assert.equal(pbNivelDeTramo(5000), "bueno");
  assert.equal(pbNivelDeTramo("5000"), "bueno");
  // Por el monto, el tramo también implica el nivel.
  assert.equal(pbNivelDeTramo(pbTramoPara(500).hasta), "malo");
  assert.equal(pbNivelDeTramo(pbTramoPara(1000).hasta), "regular");
  assert.equal(pbNivelDeTramo(pbTramoPara(3000).hasta), "bueno");
});

test("PERFILES: el tope de Malo es 700 y las tasas no se tocan (fallback de viejos)", () => {
  assert.equal(PERFILES.malo.max, 700);
  assert.equal(PERFILES.malo.maxPlazo, 3);
  assert.equal(PERFILES.malo.total, 0.08);
  assert.equal(PERFILES.malo.interes, 0.034);
  assert.equal(PERFILES.malo.cargos, 0.046);
  assert.equal(PERFILES.regular.max, 2500);
  assert.equal(PERFILES.regular.total, 0.07);
  assert.equal(PERFILES.bueno.max, 5000);
  assert.equal(PERFILES.bueno.total, 0.055);
});

test("erroresDeTramo: sin tramo no se genera la aprobación", () => {
  assert.deepEqual(erroresDeTramo(700, 3, "", "Juan 70000000"), [
    "Elegí el tramo aprobado.",
  ]);
  assert.deepEqual(erroresDeTramo(700, 3, undefined, "Juan 70000000"), [
    "Elegí el tramo aprobado.",
  ]);
});

test("erroresDeTramo: el monto tiene que caer dentro del tramo elegido", () => {
  // 800 ya no es tramo 1 (tope 700) ni tramo 2 (desde 701): en el
  // tramo 1 se pasa, en el tramo 2 todavía no llega.
  assert.ok(erroresDeTramo(800, 3, "700", "Juan 70000000").length > 0);
  assert.ok(erroresDeTramo(500, 3, "2500", "").length > 0);
  assert.ok(erroresDeTramo(2501, 3, "2500", "").length > 0);
  assert.ok(erroresDeTramo(5000, 3, "2500", "").length > 0);
  assert.ok(erroresDeTramo(2500, 3, "5000", "").length > 0);
  // Dentro del tramo, sin errores.
  assert.deepEqual(erroresDeTramo(700, 3, "700", "Juan 70000000"), []);
  assert.deepEqual(erroresDeTramo(1, 1, "700", "Juan 70000000"), []);
  assert.deepEqual(erroresDeTramo(701, 3, "2500", ""), []);
  assert.deepEqual(erroresDeTramo(2500, 12, "2500", ""), []);
  assert.deepEqual(erroresDeTramo(2501, 12, "5000", ""), []);
  assert.deepEqual(erroresDeTramo(5000, 12, "5000", ""), []);
  // Monto en cero no pasa.
  assert.ok(erroresDeTramo(0, 3, "700", "Juan 70000000").length > 0);
});

test("erroresDeTramo: en el tramo 1 el garante es obligatorio y el plazo máximo es 3 meses", () => {
  // Sin garante, el tramo 1 no se aprueba.
  const sinGarante = erroresDeTramo(700, 3, "700", "");
  assert.ok(
    sinGarante.some((e) => e.includes("garante")),
    "el tramo 1 (Malo) debería exigir garante, pero no lo pidió: " + sinGarante.join(" ")
  );
  // Con garante, pasa.
  assert.deepEqual(erroresDeTramo(700, 3, "700", "Juan 70000000"), []);
  // Plazo de 4 meses en el tramo 1 no pasa.
  const plazoLargo = erroresDeTramo(700, 4, "700", "Juan 70000000");
  assert.ok(
    plazoLargo.some((e) => e.includes("3 meses")),
    "el tramo 1 debería cortar el plazo a 3 meses: " + plazoLargo.join(" ")
  );
  // Plazo de 3 meses sí pasa.
  assert.deepEqual(erroresDeTramo(700, 3, "700", "Juan 70000000"), []);
  // En los tramos 2 y 3 no hace falta garante y el plazo llega a 12.
  assert.deepEqual(erroresDeTramo(2500, 12, "2500", ""), []);
  assert.deepEqual(erroresDeTramo(5000, 12, "5000", ""), []);
  // Sin plazo no pasa.
  assert.ok(erroresDeTramo(700, 0, "700", "Juan 70000000").length > 0);
});

// --- El desplegable en la página ----------------------------------------

function seccion(id) {
  const ini = html.indexOf('<section id="' + id + '"');
  assert.ok(ini !== -1, "no se encontró la sección " + id);
  const finSec = html.indexOf("</section>", ini);
  return html.slice(ini, finSec);
}

test("el desplegable de aprobación muestra los tres tramos, no los niveles viejos", () => {
  assert.ok(
    html.includes('<label for="ap-perfil">Tramo aprobado *</label>'),
    "la etiqueta debería decir Tramo aprobado"
  );
  assert.ok(
    html.includes('<option value="700">Crédito nuevo / Crédito malo — Bs 1 a 700 — 8% mensual</option>'),
    "falta el tramo 1 (crédito nuevo / crédito malo)"
  );
  assert.ok(
    html.includes('<option value="2500">Bs 701 a 2.500 — 7% mensual</option>'),
    "falta el tramo 2"
  );
  assert.ok(
    html.includes('<option value="5000">Bs 2.501 a 5.000 — 5,5% mensual</option>'),
    "falta el tramo 3"
  );
  const iniSel = html.indexOf('<select id="ap-perfil"');
  const finSel = html.indexOf("</select>", iniSel);
  const sel = html.slice(iniSel, finSel);
  assert.ok(!sel.includes('value="bueno"'), "el desplegable ya no debería tener el nivel Bueno");
  assert.ok(!sel.includes('value="regular"'), "el desplegable ya no debería tener el nivel Regular");
  assert.ok(!sel.includes('value="malo"'), "el desplegable ya no debería tener el nivel Malo");
  assert.ok(!sel.includes("hasta Bs 1.000"), "el tope viejo de Malo no debería quedar en el desplegable");
  assert.equal(html.indexOf("Nivel aprobado"), -1, "la etiqueta vieja no debería quedar en la página");
  assert.equal(html.indexOf("Elegí el nivel"), -1, "el texto viejo no debería quedar en la página");
});

test("la aprobación habla de tramos y el garante es del crédito nuevo / crédito malo", () => {
  assert.ok(html.includes("Cada tramo tiene su tope"), "falta el texto nuevo de topes por tramo");
  assert.ok(
    html.includes("crédito nuevo / crédito malo hasta Bs 700 (máximo 3 meses y siempre con garante)"),
    "falta el tope del tramo 1 con garante y 3 meses"
  );
  assert.equal(
    html.indexOf("Los límites de cada nivel"),
    -1,
    "el texto viejo de límites por nivel no debería quedar"
  );
  assert.ok(
    html.includes("Garante (obligatorio en crédito nuevo / crédito malo)"),
    "la etiqueta del garante debería nombrar el crédito nuevo / crédito malo"
  );
  assert.equal(
    html.indexOf("Garante (obligatorio en nivel Malo)"),
    -1,
    "la etiqueta vieja del garante no debería quedar"
  );
});

test("la tarjeta Malo de Niveles y el nivel del historial ya dicen Bs 700", () => {
  const niveles = seccion("niveles");
  assert.ok(niveles.includes("Hasta Bs 700"), "la tarjeta Malo debería decir Hasta Bs 700");
  assert.equal(
    niveles.indexOf("Hasta Bs 1.000"),
    -1,
    "el tope viejo de Malo no debería quedar en Niveles"
  );
  assert.ok(
    html.includes('<option value="malo">Malo — hasta Bs 700 · máx. 3 meses · con garante</option>'),
    "el desplegable de nivel del historial debería decir hasta Bs 700"
  );
});

test("el submit deriva el nivel del tramo y la tasa sigue saliendo del monto", () => {
  assert.ok(
    html.includes('var clave = pbNivelDeTramo(val("ap-perfil"));'),
    "el submit debería derivar el nivel del tramo elegido"
  );
  assert.ok(
    html.includes('erroresDeTramo(monto, plazo, val("ap-perfil"), garante)'),
    "el submit debería validar por tramo"
  );
  assert.ok(
    html.includes("datos.ti = tramo.interes"),
    "la tasa guardada debería seguir saliendo del tramo por monto"
  );
  assert.ok(
    html.includes("datos.tc = tramo.cargos"),
    "los cargos guardados deberían seguir saliendo del tramo por monto"
  );
  // El nivel se sigue guardando en el registro y mostrando donde
  // corresponde (resumen, planilla, WhatsApp, historial).
  assert.ok(html.includes("nv: clave"), "el nivel derivado debería guardarse en los datos");
  assert.ok(html.includes('"Nivel: " + p.nombre'), "el resumen debería seguir mostrando el nivel");
});

// --- Comportamiento: elegir un tramo mueve el monto --------------------

function crearElemento(id) {
  let _value = "";
  const el = {
    id: id || "",
    _listeners: {},
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    hidden: false,
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    dispatchEvent(ev) {
      (this._listeners[ev.type] || []).forEach((fn) => fn.call(this, ev));
    },
    dispatch(type, ev) {
      this.dispatchEvent(ev || { type });
    },
    setAttribute() {},
    removeAttribute() {},
    scrollIntoView() {},
  };
  Object.defineProperty(el, "value", {
    get() { return _value; },
    set(v) { _value = String(v); },
  });
  Object.defineProperty(el, "textContent", {
    get() { return this._text || ""; },
    set(v) { this._text = String(v); },
  });
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html || ""; },
    set(v) { this._html = String(v); },
  });
  return el;
}

function prepararAprobacion() {
  const elementos = {};
  const ctx = {
    console,
    document: {
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElemento(id);
        return elementos[id];
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    },
    Event: function Event(type, opts) {
      this.type = type;
      this.bubbles = !!(opts && opts.bubbles);
    },
    pbTramoPara,
    val(id) {
      const el = ctx.document.getElementById(id);
      return el ? el.value.trim() : "";
    },
  };
  const ini = html.indexOf("/* Tramo aprobado (decisión de Yamal, 2026-12-08)");
  assert.ok(ini !== -1, "no se encontró el bloque de listeners del tramo aprobado");
  const finBloque = html.indexOf('aprobForm.addEventListener("submit"', ini);
  assert.ok(finBloque > ini, "no se encontró el fin del bloque de listeners");
  vm.createContext(ctx);
  vm.runInContext(html.slice(ini, finBloque), ctx, { filename: "aprobacion-tramo.js" });
  return { ctx, elementos };
}

test("elegir un tramo mueve el monto aprobado a su tope", () => {
  const { elementos } = prepararAprobacion();
  const sel = elementos["ap-perfil"];
  const monto = elementos["ap-monto"];
  monto.value = "1000";
  sel.value = "2500";
  sel.dispatchEvent({ type: "change" });
  assert.equal(Number(monto.value), 2500);
  sel.value = "700";
  sel.dispatchEvent({ type: "change" });
  assert.equal(Number(monto.value), 700);
  sel.value = "5000";
  sel.dispatchEvent({ type: "change" });
  assert.equal(Number(monto.value), 5000);
});

test("si el monto cambia a mano, el tramo sigue al monto", () => {
  const { elementos } = prepararAprobacion();
  const sel = elementos["ap-perfil"];
  const monto = elementos["ap-monto"];
  monto.value = "3000";
  monto.dispatchEvent({ type: "input" });
  assert.equal(sel.value, "5000");
  monto.value = "500";
  monto.dispatchEvent({ type: "input" });
  assert.equal(sel.value, "700");
  monto.value = "1500";
  monto.dispatchEvent({ type: "input" });
  assert.equal(sel.value, "2500");
});

test("sin tramo elegido, el monto no se mueve", () => {
  const { elementos } = prepararAprobacion();
  const sel = elementos["ap-perfil"];
  const monto = elementos["ap-monto"];
  monto.value = "1000";
  sel.value = "";
  sel.dispatchEvent({ type: "change" });
  assert.equal(Number(monto.value), 1000);
});
