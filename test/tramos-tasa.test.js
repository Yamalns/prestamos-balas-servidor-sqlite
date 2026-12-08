// test/tramos-tasa.test.js — Tramos de tasa por monto (decisión de Yamal, 2026-12-08).
// La tasa de un préstamo nuevo sale del MONTO, no del nivel:
//   hasta Bs 700: 8% mensual; de Bs 701 a Bs 2.500: 7%; de Bs 2.501 a
//   Bs 5.000: 5,5%. El primer préstamo ahora topa en Bs 700 (antes
//   Bs 500). El desglose interés/cargos mantiene la proporción de la
//   estructura del 8% (3,4% interés + 4,6% cargos = 42,5% / 57,5% del
//   total), así que:
//   8%   → interés 3,40% + cargos 4,60%
//   7%   → interés 2,98% + cargos 4,02%
//   5,5% → interés 2,34% + cargos 3,16%
//
// El test extrae el bloque autocontenido de public/index.html (PERFILES,
// TRAMOS_TASA + las funciones pb*) y lo corre en Node, sin document ni
// localStorage, igual que test/reglas-credito.test.js. También revisa
// que la página servida muestre los tramos, el tope nuevo y el mensaje
// de pago amortizable, y que el tope viejo de Bs 500 ya no salga como
// vigente (solo queda en un comentario que dice que era el de antes).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);
const inicio = html.indexOf("var PERFILES = {");
const fin = html.indexOf("/* == fin reglas de crédito == */");
assert.ok(inicio !== -1 && fin > inicio, "no se encontró el bloque de reglas de crédito");
const trozo = html.slice(inicio, fin);

const reglas = new Function(
  trozo +
    "\nreturn { pbTramoPara, pbTotalPlan, pbTotalPlanTramo, pbTotalPlanTasas, pbPerfilPlanilla, pbSaldoRestante, pbRegistrarEventoFirma, TRAMOS_TASA, TOPE_PRIMERA_VEZ };"
)();
const {
  pbTramoPara,
  pbTotalPlan,
  pbTotalPlanTramo,
  pbTotalPlanTasas,
  pbPerfilPlanilla,
  pbSaldoRestante,
  pbRegistrarEventoFirma,
  TRAMOS_TASA,
  TOPE_PRIMERA_VEZ,
} = reglas;

// --- Tramos por monto -------------------------------------------------

test("tramos: los límites son 700, 2.500 y 5.000", () => {
  assert.equal(TRAMOS_TASA.length, 3);
  assert.equal(TRAMOS_TASA[0].hasta, 700);
  assert.equal(TRAMOS_TASA[1].hasta, 2500);
  assert.equal(TRAMOS_TASA[2].hasta, 5000);
});

test("pbTramoPara: 700 es 8%, 701 es 7%, 2.500 es 7%, 2.501 es 5,5%", () => {
  assert.equal(pbTramoPara(300).total, 0.08);
  assert.equal(pbTramoPara(700).total, 0.08);
  assert.equal(pbTramoPara(701).total, 0.07);
  assert.equal(pbTramoPara(2500).total, 0.07);
  assert.equal(pbTramoPara(2501).total, 0.055);
  assert.equal(pbTramoPara(5000).total, 0.055);
  // Más de 5.000 se queda en el último tramo (el tope de la página es 5.000).
  assert.equal(pbTramoPara(9000).total, 0.055);
  assert.equal(pbTramoPara(700).nombre, "Hasta Bs 700");
  assert.equal(pbTramoPara(1000).nombre, "Bs 701 a Bs 2.500");
  assert.equal(pbTramoPara(3000).nombre, "Bs 2.501 a Bs 5.000");
});

test("desglose interés/cargos: números exactos por tramo (para confirmar Yamal)", () => {
  // 8%: 3,4% + 4,6% (la estructura original).
  assert.equal(pbTramoPara(700).interes, 0.034);
  assert.equal(pbTramoPara(700).cargos, 0.046);
  // 7%: 2,98% + 4,02%.
  assert.equal(pbTramoPara(1000).interes, 0.0298);
  assert.equal(pbTramoPara(1000).cargos, 0.0402);
  // 5,5%: 2,34% + 3,16%.
  assert.equal(pbTramoPara(3000).interes, 0.0234);
  assert.equal(pbTramoPara(3000).cargos, 0.0316);
  // En los tres tramos el interés es el 42,5% del total y los cargos
  // el 57,5% (la proporción de la estructura del 8%), redondeados a
  // dos decimales: 2,975% → 2,98% y 4,025% → 4,02%; 2,3375% → 2,34%
  // y 3,1625% → 3,16%. Por el redondeo el cociente difiere del
  // 42,5% exacto en menos de una milésima, y la suma sigue siendo
  // el total del tramo.
  TRAMOS_TASA.forEach((t) => {
    assert.ok(Math.abs(t.interes / t.total - 0.425) < 0.001, t.nombre);
    assert.ok(Math.abs(t.cargos / t.total - 0.575) < 0.001, t.nombre);
    assert.equal(Math.round((t.interes + t.cargos) * 10000) / 10000, t.total);
  });
});

test("pbTotalPlanTramo: el total sale del tramo por monto", () => {
  assert.equal(pbTotalPlanTramo(300, 1), 324); // 300 + 8%
  assert.equal(pbTotalPlanTramo(700, 1), 756); // 700 + 8%
  assert.equal(pbTotalPlanTramo(1000, 3), 1140); // 7%
  assert.equal(pbTotalPlanTramo(2500, 1), 2675); // 2500 + 7%
  assert.equal(pbTotalPlanTramo(2501, 1), 2638.56); // 2501 + 5,5%
  assert.equal(pbTotalPlanTramo(3000, 1), 3165); // 3000 + 5,5%
  // pbTotalPlanTasas con la tasa del tramo da lo mismo.
  assert.equal(pbTotalPlanTasas(1000, 3, 0.0298, 0.0402), 1140);
});

test("pbTotalPlan por nivel no cambia: los préstamos viejos conservan su total", () => {
  assert.equal(pbTotalPlan(300, 1, "regular"), 321);
  assert.equal(pbTotalPlan(1000, 3, "regular"), 1140);
  assert.equal(pbTotalPlan(1000, 3, "malo"), 1160);
  assert.equal(pbTotalPlan(5000, 12, "bueno"), 6787.49);
  // Un préstamo de Bs 300 a 1 mes: por nivel Regular eran Bs 321, por
  // tramo por monto son Bs 324 (8%): la diferencia es la que cambia
  // con los tramos nuevos.
  assert.notEqual(pbTotalPlanTramo(300, 1), pbTotalPlan(300, 1, "regular"));
});

test("pbPerfilPlanilla: si el préstamo guardó su tasa (ti/tc) se usa esa; si no, la de su nivel", () => {
  const conTasa = pbPerfilPlanilla({ m: 1000, nv: "regular", ti: 0.034, tc: 0.046 });
  assert.equal(conTasa.interes, 0.034);
  assert.equal(conTasa.cargos, 0.046);
  assert.equal(conTasa.total, 0.08);
  const sinTasa = pbPerfilPlanilla({ m: 1000, nv: "regular" });
  assert.equal(sinTasa.interes, 0.0298);
  assert.equal(sinTasa.cargos, 0.0402);
  assert.equal(sinTasa.total, 0.07);
  assert.equal(pbPerfilPlanilla({ m: 1000, nv: "inventado" }), undefined);
});

test("pbSaldoRestante usa la tasa guardada (ti/tc) cuando existe", () => {
  const hist = { clientes: {} };
  // Bs 1.000 a 3 meses: por nivel Regular, Bs 1.140; con la tasa del
  // tramo del 8% guardada, Bs 1.160.
  assert.equal(
    pbSaldoRestante({ m: 1000, p: 3, nv: "regular", ci: "1234567", estado: "emitido" }, hist),
    1140
  );
  assert.equal(
    pbSaldoRestante({ m: 1000, p: 3, nv: "regular", ti: 0.034, tc: 0.046, ci: "1234567", estado: "emitido" }, hist),
    1160
  );
});

test("tope de primera vez: 700 (antes 500)", () => {
  assert.equal(TOPE_PRIMERA_VEZ, 700);
});

// --- Evento de firma (puro, del bloque de reglas) ----------------------

test("pbRegistrarEventoFirma: guarda nombre, fecha y hora; un código no se repite", () => {
  const vacio = {};
  const uno = pbRegistrarEventoFirma(vacio, "PB1-007", "Rosa María", "2026-12-08", "07:15");
  assert.deepEqual(uno, {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
  });
  // No pisa el mapa original.
  assert.deepEqual(vacio, {});
  // Un segundo evento para el mismo código no lo pisa.
  const dos = pbRegistrarEventoFirma(uno, "PB1-007", "Rosa María", "2026-12-09", "09:00");
  assert.deepEqual(dos, uno);
  // Otro código sí se agrega.
  const tres = pbRegistrarEventoFirma(uno, "PB1-008", "Juan Perez", "2026-12-08", "10:00");
  assert.equal(Object.keys(tres).length, 2);
  // Código con otro formato y fecha con otro formato no se guardan.
  assert.deepEqual(pbRegistrarEventoFirma({}, "PB-007", "Rosa María", "2026-12-08", "07:15"), {});
  assert.deepEqual(pbRegistrarEventoFirma({}, "PB1-007", "Rosa María", "08/12/2026", "07:15"), {});
  // Sin hora también vale (eventos completados desde firmas viejas).
  assert.deepEqual(pbRegistrarEventoFirma({}, "PB1-007", "Rosa María", "2026-12-08", ""), {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "" },
  });
});

// --- Textos de la página servida ---------------------------------------

test("la página muestra los tramos por monto y el tope de Bs 700", () => {
  assert.ok(html.includes("Hasta Bs 700"), "falta el tramo hasta Bs 700");
  assert.ok(html.includes("Bs 701 a Bs 2.500"), "falta el tramo de Bs 701 a Bs 2.500");
  assert.ok(html.includes("Bs 2.501 a Bs 5.000"), "falta el tramo de Bs 2.501 a Bs 5.000");
  assert.ok(html.includes("Interés 2,98% + cargos 4,02%"), "falta el desglose del 7%");
  assert.ok(html.includes("Interés 2,34% + cargos 3,16%"), "falta el desglose del 5,5%");
  assert.ok(html.includes("Te ofrecemos hasta Bs 700"), "falta el mensaje del tope de primera vez");
  assert.ok(html.includes("El primer préstamo es de hasta Bs 700"), "falta el tope en la calculadora");
  // El tope viejo de Bs 500 solo queda en el comentario que dice que
  // era el de antes (2026-12-08); ya no sale como vigente en la página.
  const menciones = html.match(/Bs 500/g) || [];
  assert.equal(menciones.length, 1, "Bs 500 debería aparecer una sola vez (el comentario histórico)");
  assert.ok(html.includes("antes Bs 500"), "la única mención de Bs 500 debería ser el comentario histórico");
});

test("la página explica la evaluación formal y el pago amortizable", () => {
  assert.ok(
    html.includes("Todo crédito se otorga según la evaluación final de Préstamos Balas, considerando los pagos a tiempo, los garantes y los ingresos del solicitante."),
    "falta el texto formal de evaluación"
  );
  assert.ok(html.includes("Pago amortizable:"), "falta el mensaje de pago amortizable");
  assert.ok(
    html.includes("puede devolverlo antes de tiempo y terminar el préstamo"),
    "falta la parte del pago anticipado del préstamo"
  );
  // El mensaje amortizable está en la calculadora y en el PDF (dos veces).
  const veces = html.match(/Pago amortizable:/g) || [];
  assert.ok(veces.length >= 2, "el mensaje amortizable debería estar en la página y en el PDF, no solo en uno");
});
