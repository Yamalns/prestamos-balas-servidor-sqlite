// test/solicitud-garante.test.js — Garante obligatorio en la primera
// vez (decisión de Yamal, 2026-12-08): cuando un cliente pide su
// PRIMER préstamo, tiene que tener un garante sí o sí (tramo 1: hasta
// Bs 700, máximo 3 meses, con garante). Hoy el garante en la solicitud
// era opcional ("si aplica"), así que la solicitud llegaba sin garante
// y la aprobación se trababa. Ahora la solicitud pregunta si es la
// primera vez y, si lo es, el garante es obligatorio: sin garante no
// se arma la solicitud (ni se envía por WhatsApp, ni se copia, ni se
// descarga).
//
// El test corre la región de la solicitud de public/index.html en
// Node con un documento falso, como el arnés de
// test/calculadora-tramos.test.js. La región va de
// 'var form = document.getElementById("solForm");' hasta el comentario
// del enlace de envío (antes del listener de btnWhats).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

const MENSAJE =
  "Como es tu primera vez, necesitás un garante sí o sí: tu primer préstamo es de hasta Bs 700, máximo 3 meses y con garante.";

const INICIO = 'var form = document.getElementById("solForm");';
const FIN_MARCA = "/* El enlace de envío se reconstruye en el momento exacto del toque";
const inicio = html.indexOf(INICIO);
const fin = html.indexOf(FIN_MARCA, inicio);
assert.ok(inicio !== -1 && fin > inicio, "no se encontró la región de la solicitud");
const trozo = html.slice(inicio, fin);

function crearElemento(id) {
  const el = {
    id: id || "",
    _listeners: {},
    _text: "",
    _html: "",
    style: {},
    dataset: {},
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    hidden: false,
    disabled: false,
    value: "",
    files: [],
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    dispatch(type, ev) {
      (this._listeners[type] || []).forEach((fn) => fn.call(this, ev || {}));
    },
    setAttribute() {},
    removeAttribute() {},
    scrollIntoView() {},
  };
  Object.defineProperty(el, "textContent", {
    get() { return this._text; },
    set(v) { this._text = String(v); },
  });
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html; },
    set(v) { this._html = String(v); },
  });
  return el;
}

function prepararSolicitud() {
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
      createElement() {
        return { style: {}, appendChild() {}, select() {} };
      },
      body: { appendChild() {}, removeChild() {} },
    },
    soloDigitos(s) {
      return String(s || "").replace(/\D/g, "");
    },
    fmt(n) {
      return "Bs " + n;
    },
    aplicarWhatsApp() {},
    datosCredito() {
      return { codigos: {}, historial: { clientes: {} }, hoy: "2026-12-08" };
    },
    pbEvaluarSolicitud() {
      return { permitido: true };
    },
  };
  vm.createContext(ctx);
  vm.runInContext(trozo, ctx, { filename: "solicitud.js" });
  return { ctx, elementos };
}

// Llena los campos obligatorios y el depósito, sin garante.
function llenarBasico(ctx) {
  const g = (id) => ctx.document.getElementById(id);
  g("f-nombre").value = "Juan Pérez";
  g("f-carnet").value = "1234567";
  g("f-celular").value = "70000000";
  g("f-trabajo").value = "Comerciante";
  g("f-ingresos").value = "3000";
  g("f-monto").value = "700";
  g("f-plazo").value = "3";
  g("f-dep-cuenta").value = "1234567890";
}

function enviar(elementos) {
  elementos["solForm"].dispatch("submit", {
    type: "submit",
    preventDefault() {},
  });
}

// --- La pregunta y el mensaje en la página -----------------------------

test("la solicitud pregunta si es la primera vez, con Sí / No", () => {
  assert.ok(
    html.includes('<label for="f-primera-vez">¿Es tu primera vez pidiendo un préstamo con Préstamos Balas? *</label>'),
    "falta la pregunta de primera vez"
  );
  assert.ok(
    html.includes('<option value="si">Sí, es mi primera vez</option>'),
    "falta la opción Sí, es mi primera vez"
  );
  assert.ok(
    html.includes('<option value="no">No, ya pedí un préstamo antes</option>'),
    "falta la opción No, ya pedí un préstamo antes"
  );
  assert.ok(
    html.includes("Si es tu primera vez, tu préstamo es de hasta Bs 700, máximo 3 meses y con garante sí o sí."),
    "falta la explicación de primera vez antes de enviar"
  );
  assert.ok(
    html.includes(MENSAJE),
    "falta el mensaje claro del garante obligatorio para primera vez"
  );
  assert.ok(
    html.includes("El garante es obligatorio si es tu primera vez"),
    "la pista del garante debería nombrar la primera vez"
  );
  assert.ok(
    html.includes('"Primera vez pidiendo un préstamo: " + (primeraVezVal === "si" ? "Sí" : "No")'),
    "el texto de la solicitud debería llevar si es primera vez o no"
  );
});

// --- La regla pura -------------------------------------------------------

test("erroresGarantePrimeraVez: sin responder, sin garante y con garante", () => {
  const { ctx } = prepararSolicitud();
  const errs = (...args) => Array.from(ctx.erroresGarantePrimeraVez(...args));
  assert.deepEqual(errs("", "", false), [
    "Elegí si es tu primera vez pidiendo un préstamo con Préstamos Balas.",
  ]);
  assert.deepEqual(errs(undefined, "", false), [
    "Elegí si es tu primera vez pidiendo un préstamo con Préstamos Balas.",
  ]);
  // No es primera vez: el garante sigue siendo opcional.
  assert.deepEqual(errs("no", "", false), []);
  assert.deepEqual(errs("no", "Juan 70000000", true), []);
  // Primera vez sin garante: el mensaje exacto.
  assert.deepEqual(errs("si", "", false), [MENSAJE]);
  assert.deepEqual(errs("si", "", true), [MENSAJE]);
  // Primera vez con nombre pero sin foto: el mensaje más la foto.
  const sinFoto = errs("si", "Juan 70000000", false);
  assert.equal(sinFoto.length, 1);
  assert.ok(sinFoto[0].includes(MENSAJE), "debería llevar el mensaje de primera vez");
  assert.ok(
    sinFoto[0].includes("Falta la foto actual de tu garante"),
    "debería pedir la foto del garante: " + sinFoto[0]
  );
  // Primera vez con nombre y foto: pasa.
  assert.deepEqual(errs("si", "Juan 70000000", true), []);
});

// --- Comportamiento del formulario ---------------------------------------

test("primera vez = Sí fija el garante en sí, lo bloquea y muestra el mensaje", () => {
  const { elementos } = prepararSolicitud();
  const selPrimera = elementos["f-primera-vez"];
  const selGarante = elementos["f-tiene-garante"];
  const bloque = elementos["garanteBloque"];
  const estado = elementos["garanteEstado"];
  selGarante.value = "no";
  bloque.hidden = true;
  selPrimera.value = "si";
  selPrimera.dispatch("change");
  assert.equal(selGarante.value, "si");
  assert.equal(selGarante.disabled, true);
  assert.equal(bloque.hidden, false);
  assert.equal(estado.textContent, MENSAJE);
});

test("primera vez = No vuelve a dejar el garante opcional", () => {
  const { elementos } = prepararSolicitud();
  const selPrimera = elementos["f-primera-vez"];
  const selGarante = elementos["f-tiene-garante"];
  const bloque = elementos["garanteBloque"];
  const estado = elementos["garanteEstado"];
  selPrimera.value = "si";
  selPrimera.dispatch("change");
  assert.equal(selGarante.disabled, true);
  selPrimera.value = "no";
  selPrimera.dispatch("change");
  assert.equal(selGarante.disabled, false);
  assert.equal(estado.textContent, "");
  // Con el garante en "sí", el bloque sigue visible; con "no", se esconde.
  assert.equal(bloque.hidden, false);
  selGarante.value = "no";
  selGarante.dispatch("change");
  assert.equal(bloque.hidden, true);
});

// --- El envío se bloquea o pasa ------------------------------------------

test("primera vez sin garante: la solicitud no se arma y sale el mensaje claro", () => {
  const { ctx, elementos } = prepararSolicitud();
  llenarBasico(ctx);
  elementos["f-primera-vez"].value = "si";
  elementos["f-primera-vez"].dispatch("change");
  enviar(elementos);
  assert.equal(elementos["summary"].classList.contains("show"), false);
  assert.equal(elementos["garanteEstado"].textContent, MENSAJE);
  assert.equal(elementos["summaryText"].textContent, "");
});

test("primera vez con nombre pero sin foto del garante: se bloquea pidiendo la foto", () => {
  const { ctx, elementos } = prepararSolicitud();
  llenarBasico(ctx);
  elementos["f-primera-vez"].value = "si";
  elementos["f-primera-vez"].dispatch("change");
  ctx.document.getElementById("f-garante").value = "Juan Pérez 70000000";
  enviar(elementos);
  assert.equal(elementos["summary"].classList.contains("show"), false);
  assert.ok(
    elementos["garanteEstado"].textContent.includes("Falta la foto actual de tu garante"),
    "debería pedir la foto del garante"
  );
});

test("primera vez con garante y foto: la solicitud se arma y lleva los datos del garante", () => {
  const { ctx, elementos } = prepararSolicitud();
  llenarBasico(ctx);
  elementos["f-primera-vez"].value = "si";
  elementos["f-primera-vez"].dispatch("change");
  ctx.document.getElementById("f-garante").value = "Juan Pérez 70000000";
  ctx.fotosCargadas.gFoto = "garante.jpg";
  enviar(elementos);
  assert.equal(elementos["summary"].classList.contains("show"), true);
  const texto = elementos["summaryText"].textContent;
  assert.ok(texto.includes("Primera vez pidiendo un préstamo: Sí"), "el texto debería decir que es primera vez");
  assert.ok(texto.includes("Garante: Juan Pérez 70000000"), "el texto debería llevar el garante");
  assert.ok(
    texto.includes("Foto actual del garante: cargada (garante.jpg)"),
    "el texto debería llevar la foto del garante"
  );
});

test("no es primera vez sin garante: la solicitud se arma igual, como antes", () => {
  const { ctx, elementos } = prepararSolicitud();
  llenarBasico(ctx);
  elementos["f-primera-vez"].value = "no";
  elementos["f-primera-vez"].dispatch("change");
  enviar(elementos);
  assert.equal(elementos["summary"].classList.contains("show"), true);
  const texto = elementos["summaryText"].textContent;
  assert.ok(texto.includes("Primera vez pidiendo un préstamo: No"), "el texto debería decir que no es primera vez");
  assert.ok(texto.includes("Garante: —"), "sin garante, el texto debería llevar el guion");
});

test("sin responder si es primera vez: la solicitud no se arma", () => {
  const { ctx, elementos } = prepararSolicitud();
  llenarBasico(ctx);
  // f-primera-vez queda en "" (sin responder).
  enviar(elementos);
  assert.equal(elementos["summary"].classList.contains("show"), false);
  assert.ok(
    elementos["garanteEstado"].textContent.includes("Elegí si es tu primera vez"),
    "debería pedir que responda si es primera vez"
  );
  assert.equal(elementos["summaryText"].textContent, "");
});
