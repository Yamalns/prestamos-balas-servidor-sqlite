// test/calculadora-tramos.test.js — La calculadora con los tres tramos
// (decisión de Yamal, 2026-12-08): los cuadritos de la calculadora ya
// no son los niveles (Bueno/Regular/Malo) sino los tres tramos por
// monto. Tocar un cuadrito mueve el monto a ese tramo y recalcula.
// La calculadora ya no limita por nivel (monto hasta Bs 5.000, plazo
// hasta 12 meses); solo el tope personal por carnet sigue limitando
// el monto (primera vez Bs 700, progreso Bs 2.500, Bueno Bs 5.000).
//
// El test corre la región de la calculadora de public/index.html en
// Node con un documento falso, como el arnés de
// test/ajustes-negocio.test.js. La región va de "var PERFILES = {" a
// la llamada inicial a calcular(); solo depende de `soloDigitos`,
// que se da en el contexto (en la página vive más abajo en el script).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

const INICIO = "var PERFILES = {";
const FIN_MARCA = "\n  calcular();\n";
const inicio = html.indexOf(INICIO);
const fin = html.indexOf(FIN_MARCA, inicio);
assert.ok(inicio !== -1 && fin > inicio, "no se encontró la región de la calculadora");
const trozo = html.slice(inicio, fin + FIN_MARCA.length);

function crearElemento(id) {
  const el = {
    id: id || "",
    children: [],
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
    value: "",
    max: "",
    min: "",
    href: "",
    src: "",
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

// Un radio de verdad: marcar uno desmarca a los demás del grupo.
function crearRadio(id, value, checked) {
  const el = crearElemento(id);
  el.value = value;
  el._checked = !!checked;
  el._grupo = null;
  Object.defineProperty(el, "checked", {
    get() { return this._checked; },
    set(v) {
      this._checked = !!v;
      if (v && this._grupo) {
        this._grupo.forEach((otro) => {
          if (otro !== this) otro._checked = false;
        });
      }
    },
  });
  return el;
}

function prepararCalculadora(semilla) {
  const elementos = {};
  const radios = [
    crearRadio("t-700", "700", false),
    crearRadio("t-2500", "2500", true),
    crearRadio("t-5000", "5000", false),
  ];
  radios.forEach((r) => {
    r._grupo = radios;
    elementos[r.id] = r;
  });
  const ctx = {
    console,
    document: {
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElemento(id);
        return elementos[id];
      },
      querySelectorAll(sel) {
        if (sel === 'input[name="tramo"]') return radios;
        return [];
      },
      querySelector(sel) {
        const m = /^input\[name="tramo"\]\[value="(\d+)"\]$/.exec(sel || "");
        if (m) return radios.find((r) => r.value === m[1]) || null;
        return null;
      },
    },
    soloDigitos(s) {
      return String(s || "").replace(/\D/g, "");
    },
    codigosData: (semilla && semilla.codigos) || {},
    histData: (semilla && semilla.historial) || { clientes: {} },
    hoyISO: () => (semilla && semilla.hoy) || "2026-12-08",
  };
  // Valores iniciales iguales a los de la página.
  ctx.document.getElementById("monto").value = "1000";
  ctx.document.getElementById("montoNum").value = "1000";
  ctx.document.getElementById("plazo").value = "3";
  vm.createContext(ctx);
  vm.runInContext(trozo, ctx, { filename: "calculadora.js" });
  return { ctx, elementos, radios };
}

// Los montos formateados cambian con la configuración regional del
// sistema ("Bs 1.140,00" o "Bs 1,140.00"); para comparar se dejan
// solo los dígitos: "Bs 1.140,00" → "114000".
function soloNumeros(texto) {
  return String(texto || "").replace(/[^0-9]/g, "");
}

// --- Los cuadritos en la página ----------------------------------------

test("los tres cuadritos son los tramos, con monto y tasa", () => {
  assert.ok(html.includes("Tu tasa según el monto"), "falta el título nuevo");
  assert.ok(html.includes('id="t-700"'), "falta el cuadrito hasta Bs 700");
  assert.ok(html.includes('id="t-2500"'), "falta el cuadrito de Bs 701 a Bs 2.500");
  assert.ok(html.includes('id="t-5000"'), "falta el cuadrito de Bs 2.501 a Bs 5.000");
  assert.ok(
    html.includes('>Hasta Bs 700</span><span class="prate">8% mensual</span>'),
    "el cuadrito 1 debería decir Hasta Bs 700 · 8% mensual"
  );
  assert.ok(
    html.includes('>Bs 701 a Bs 2.500</span><span class="prate">7% mensual</span>'),
    "el cuadrito 2 debería decir Bs 701 a Bs 2.500 · 7% mensual"
  );
  assert.ok(
    html.includes('>Bs 2.501 a Bs 5.000</span><span class="prate">5,5% mensual</span>'),
    "el cuadrito 3 debería decir Bs 2.501 a Bs 5.000 · 5,5% mensual"
  );
  // Los puntos de color: rojo para el 8%, amarillo para el 7% y verde
  // para el 5,5%.
  assert.ok(
    html.includes('for="t-700"><span class="pdot" style="background:#e05244"'),
    "el cuadrito del 8% debería tener el punto rojo"
  );
  assert.ok(
    html.includes('for="t-2500"><span class="pdot" style="background:#e6b800"'),
    "el cuadrito del 7% debería tener el punto amarillo"
  );
  assert.ok(
    html.includes('for="t-5000"><span class="pdot" style="background:#2fbf71"'),
    "el cuadrito del 5,5% debería tener el punto verde"
  );
  // Los niveles viejos ya no están en la calculadora.
  assert.ok(!html.includes("Tu nivel de puntaje"), "el título viejo no debería quedar");
  assert.ok(!html.includes('name="perfil"'), "los radios de nivel no deberían quedar");
  assert.ok(!html.includes('id="p-bueno"'), "el radio Bueno no debería quedar");
  assert.ok(!html.includes('id="p-regular"'), "el radio Regular no debería quedar");
  assert.ok(!html.includes('id="p-malo"'), "el radio Malo no debería quedar");
  // El cuadrito viejo de Malo ya no está en la calculadora (el texto
  // del nivel Malo sigue en los selects del dueño — Aprobación e
  // Historial — donde el nivel sí corresponde).
  const iniCalc = html.indexOf('<section id="calculadora"');
  const finCalc = html.indexOf("</section>", iniCalc);
  const calc = html.slice(iniCalc, finCalc);
  assert.ok(
    !calc.includes("hasta Bs 1.000 · máx. 3 meses · con garante"),
    "el cuadrito viejo de Malo no debería quedar en la calculadora"
  );
  assert.ok(!calc.includes("Bueno"), "los niveles viejos no deberían quedar en la calculadora");
  assert.ok(!calc.includes("Regular / Nuevo"), "los niveles viejos no deberían quedar en la calculadora");
  assert.ok(!calc.includes("Malo"), "los niveles viejos no deberían quedar en la calculadora");
});

// --- Comportamiento de la calculadora -----------------------------------

test("al cargar, monto 1.000 con tasa del tramo 7% y el cuadrito 7% marcado", () => {
  const { elementos, radios } = prepararCalculadora();
  assert.equal(radios[1].checked, true);
  assert.equal(radios[0].checked, false);
  assert.equal(radios[2].checked, false);
  assert.equal(elementos.resInteres.textContent, "2,98% sobre el saldo");
  assert.equal(elementos.resCargos.textContent, "4,02% sobre el saldo");
  // Bs 1.000 a 3 meses al 7%: total Bs 1.140.
  assert.equal(soloNumeros(elementos.resTotal.textContent), "114000");
  assert.equal(soloNumeros(elementos.montoVal.textContent), "1000");
});

test("tocar el cuadrito de Bs 2.501 a Bs 5.000 mueve el monto a 5.000 con tasa 5,5%", () => {
  const { elementos, radios } = prepararCalculadora();
  radios[2].checked = true;
  radios[2].dispatch("change");
  assert.equal(Number(elementos.montoNum.value), 5000);
  assert.equal(elementos.resInteres.textContent, "2,34% sobre el saldo");
  assert.equal(elementos.resCargos.textContent, "3,16% sobre el saldo");
  // Bs 5.000 a 3 meses al 5,5%: total Bs 5.550.
  assert.equal(soloNumeros(elementos.resTotal.textContent), "555000");
  assert.equal(radios[2].checked, true);
});

test("tocar el cuadrito de Hasta Bs 700 mueve el monto a 700 con tasa 8%", () => {
  const { elementos, radios } = prepararCalculadora();
  radios[0].checked = true;
  radios[0].dispatch("change");
  assert.equal(Number(elementos.montoNum.value), 700);
  assert.equal(elementos.resInteres.textContent, "3,4% sobre el saldo");
  assert.equal(elementos.resCargos.textContent, "4,6% sobre el saldo");
  assert.equal(radios[0].checked, true);
});

test("mover el monto a 3.000 marca el cuadrito del 5,5%", () => {
  const { ctx, elementos, radios } = prepararCalculadora();
  elementos.montoNum.value = "3000";
  elementos.monto.value = "3000";
  ctx.calcular();
  assert.equal(radios[2].checked, true);
  assert.equal(radios[0].checked, false);
  assert.equal(radios[1].checked, false);
  assert.equal(elementos.resInteres.textContent, "2,34% sobre el saldo");
});

test("mover el monto a 500 marca el cuadrito del 8%", () => {
  const { ctx, elementos, radios } = prepararCalculadora();
  elementos.montoNum.value = "500";
  elementos.monto.value = "500";
  ctx.calcular();
  assert.equal(radios[0].checked, true);
  assert.equal(elementos.resInteres.textContent, "3,4% sobre el saldo");
});

test("la calculadora ya no limita por nivel: monto 5.000 y plazo 12 sin advertencia", () => {
  const { ctx, elementos } = prepararCalculadora();
  elementos.montoNum.value = "5000";
  elementos.monto.value = "5000";
  elementos.plazo.value = "12";
  ctx.calcular();
  assert.equal(Number(elementos.montoNum.value), 5000);
  assert.equal(elementos.plazoVal.textContent, "12 meses");
  assert.equal(elementos.calcWarn.classList.contains("show"), false);
  assert.equal(elementos.calcWarn.innerHTML, "");
  // Antes, con el nivel Malo el plazo se cortaba a 3 meses y el monto
  // a Bs 1.000; ahora los controles llegan a 5.000 y 12 meses.
  assert.equal(elementos.monto.max, 5000);
  assert.equal(elementos.plazo.max, 12);
});

test("con carnet de primera vez, el monto se limita a Bs 700", () => {
  const { ctx, elementos, radios } = prepararCalculadora();
  elementos.calcCarnet.value = "1234567";
  elementos.montoNum.value = "5000";
  elementos.monto.value = "5000";
  ctx.calcular();
  assert.equal(Number(elementos.montoNum.value), 700);
  assert.equal(elementos.calcWarn.classList.contains("show"), true);
  assert.ok(
    elementos.calcWarn.innerHTML.includes("Te ofrecemos hasta Bs 700"),
    "el aviso debería ser el de primera vez"
  );
  assert.ok(elementos.calcEtapaInfo.textContent.includes("Bs 700"));
  // Y el cuadrito marcado es el del tramo al que quedó el monto.
  assert.equal(radios[0].checked, true);
});

test("con carnet de primera vez, tocar el tramo de 5.000 también queda en 700", () => {
  const { ctx, elementos, radios } = prepararCalculadora();
  elementos.calcCarnet.value = "1234567";
  ctx.calcular();
  radios[2].checked = true;
  radios[2].dispatch("change");
  assert.equal(Number(elementos.montoNum.value), 700);
  assert.equal(elementos.calcWarn.classList.contains("show"), true);
  assert.equal(radios[0].checked, true);
});

test("con carnet en progreso (6 meses a tiempo), el tope es Bs 2.500", () => {
  const pagos = [];
  for (let i = 0; i < 6; i++) {
    pagos.push({ pago: "2026-06-05", venc: "2026-06-05" });
  }
  const { ctx, elementos, radios } = prepararCalculadora({
    historial: {
      clientes: {
        1234567: {
          plan: { m: 700, p: 6, nv: "regular", f: "2026-06-01" },
          pagos,
        },
      },
    },
    hoy: "2026-12-08",
  });
  elementos.calcCarnet.value = "1234567";
  elementos.montoNum.value = "5000";
  elementos.monto.value = "5000";
  ctx.calcular();
  assert.equal(Number(elementos.montoNum.value), 2500);
  assert.equal(elementos.calcWarn.classList.contains("show"), true);
  assert.ok(
    elementos.calcWarn.innerHTML.includes("Tu tope actual es de"),
    "el aviso debería ser el del tope actual"
  );
  assert.ok(elementos.calcEtapaInfo.textContent.includes("Bs 2.500"));
  assert.equal(radios[1].checked, true);
});
