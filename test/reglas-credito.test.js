// test/reglas-credito.test.js — Reglas de crédito nuevas (decisión de Yamal, 2026-12-07).
// Primera vez: tope Bs 700 (desde el 2026-12-08; antes Bs 500). Un solo
// préstamo vigente por persona (mismo carnet o misma cuenta de
// depósito). Progresión solo si paga a tiempo: a los 6 meses desde su
// primer préstamo el tope sube a Bs 2.500; a los 8 meses el nivel pasa
// a Bueno (5,5%, tope Bs 5.000).
//
// El test extrae el bloque autocontenido de public/index.html (PERFILES +
// las funciones pb*) y lo corre en Node, sin document ni localStorage.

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
    "\nreturn { pbTopePara, pbPrestamoVigente, pbEvaluarSolicitud, pbTotalPlan, pbMesesEntre, TOPE_PRIMERA_VEZ, TOPE_PROGRESO_6M };"
)();
const {
  pbTopePara,
  pbPrestamoVigente,
  pbEvaluarSolicitud,
  pbTotalPlan,
  pbMesesEntre,
  TOPE_PRIMERA_VEZ,
  TOPE_PROGRESO_6M,
} = reglas;

const HIST_VACIO = { clientes: {} };

function codigo(over) {
  return Object.assign(
    {
      n: "Cliente Prueba",
      ci: "1234567",
      m: 1000,
      p: 3,
      nv: "regular",
      f: "2026-12-15",
      g: "",
      db: "BCP",
      dc: "70150792548390",
      dt: "Cliente Prueba",
      dq: 0,
      sol: 1000,
      solId: "",
      emitido: "2026-11-15",
      estado: "firmado",
      firmado: "2026-11-16",
    },
    over || {}
  );
}

function cliente(carnet, plan, pagos) {
  return { nombre: "Cliente Prueba", carnet: carnet, plan: plan || null, pagos: pagos || [] };
}

function pago(cuota, venc, diaPago, monto) {
  return { cuota: cuota, monto: monto || 100, venc: venc, pago: diaPago };
}

test("primera vez: tope Bs 700; 700 se permite y 701 no", () => {
  const etapa = pbTopePara("1234567", {}, HIST_VACIO, "2026-12-07");
  assert.equal(etapa.etapa, "primera");
  assert.equal(etapa.tope, 700);
  assert.equal(TOPE_PRIMERA_VEZ, 700);
  assert.equal(pbEvaluarSolicitud(700, "1234567", "", "", {}, HIST_VACIO, "2026-12-07").permitido, true);
  assert.equal(pbEvaluarSolicitud(100, "1234567", "", "", {}, HIST_VACIO, "2026-12-07").permitido, true);
  const mas = pbEvaluarSolicitud(701, "1234567", "", "", {}, HIST_VACIO, "2026-12-07");
  assert.equal(mas.permitido, false);
  assert.equal(mas.motivo, "tope");
  assert.equal(mas.etapa.tope, 700);
});

test("préstamo vigente por carnet bloquea una segunda solicitud", () => {
  const codigos = { "PB1-001": codigo() };
  const vig = pbPrestamoVigente("1234567", "", "", codigos, HIST_VACIO);
  assert.ok(vig, "debería detectar el préstamo vigente");
  assert.equal(vig.codigo, "PB1-001");
  assert.equal(vig.saldo, 1140);
  // El carnet con espacios o guiones vale igual (se comparan los dígitos).
  assert.ok(pbPrestamoVigente("1 234-567", "", "", codigos, HIST_VACIO));
  const ev = pbEvaluarSolicitud(500, "1234567", "", "", codigos, HIST_VACIO, "2026-12-07");
  assert.equal(ev.permitido, false);
  assert.equal(ev.motivo, "vigente");
  assert.equal(ev.vigente.codigo, "PB1-001");
  // Otro carnet no se bloquea.
  assert.equal(pbPrestamoVigente("7654321", "", "", codigos, HIST_VACIO), null);
});

test("código anulado no es préstamo vigente ni cuenta como primer préstamo", () => {
  const codigos = { "PB1-001": codigo({ estado: "anulado" }) };
  assert.equal(pbPrestamoVigente("1234567", "", "", codigos, HIST_VACIO), null);
  const etapa = pbTopePara("1234567", codigos, HIST_VACIO, "2026-12-07");
  assert.equal(etapa.etapa, "primera");
});

test("préstamo totalmente pagado no es vigente y deja pedir de nuevo", () => {
  const codigos = { "PB1-001": codigo({ m: 300, p: 1, emitido: "2026-11-15" }) };
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 300, p: 1, nv: "regular", f: "2026-12-15" }, [
        pago(1, "2026-12-15", "2026-12-15", 321),
      ]),
    },
  };
  assert.equal(pbPrestamoVigente("1234567", "", "", codigos, hist), null);
  const ev = pbEvaluarSolicitud(500, "1234567", "", "", codigos, hist, "2026-12-07");
  assert.equal(ev.permitido, true);
  assert.equal(ev.etapa.etapa, "construyendo");
});

test("préstamo vigente por cuenta de depósito: mismo número y mismo titular", () => {
  const codigos = { "PB1-001": codigo({ ci: "9999999" }) };
  const vig = pbPrestamoVigente("1234567", "70150792548390", "Cliente Prueba", codigos, HIST_VACIO);
  assert.ok(vig, "debería detectar el préstamo por la cuenta de depósito");
  assert.equal(vig.porDeposito, true);
  assert.equal(vig.codigo, "PB1-001");
  // Mismo número pero otro titular: no es la misma persona.
  assert.equal(
    pbPrestamoVigente("1234567", "70150792548390", "Otra Persona", codigos, HIST_VACIO),
    null
  );
  // Otro número de cuenta: no se bloquea.
  assert.equal(
    pbPrestamoVigente("1234567", "70150000000000", "Cliente Prueba", codigos, HIST_VACIO),
    null
  );
  // Sin titular en la solicitud, alcanza el número de cuenta.
  assert.ok(pbPrestamoVigente("1234567", "70150792548390", "", codigos, HIST_VACIO));
});

test("plan cargado a mano en el historial, sin código, también es préstamo vigente", () => {
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 1000, p: 3, nv: "regular", f: "2026-12-15" }, []),
    },
  };
  const vig = pbPrestamoVigente("1234567", "", "", {}, hist);
  assert.ok(vig);
  assert.equal(vig.codigo, "");
  assert.equal(vig.saldo, 1140);
  const pagado = {
    clientes: {
      1234567: cliente("1234567", { m: 300, p: 1, nv: "regular", f: "2026-12-15" }, [
        pago(1, "2026-12-15", "2026-12-15", 321),
      ]),
    },
  };
  assert.equal(pbPrestamoVigente("1234567", "", "", {}, pagado), null);
});

test("progresión a los 6 meses pagando a tiempo: tope Bs 2.500", () => {
  const codigos = { "PB1-001": codigo({ m: 300, p: 1, emitido: "2026-06-01" }) };
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 300, p: 1, nv: "regular", f: "2026-07-01" }, [
        pago(1, "2026-07-01", "2026-07-01", 321),
      ]),
    },
  };
  const etapa = pbTopePara("1234567", codigos, hist, "2026-12-07");
  assert.equal(etapa.etapa, "progreso");
  assert.equal(etapa.tope, 2500);
  assert.equal(TOPE_PROGRESO_6M, 2500);
  assert.equal(etapa.meses, 6);
  assert.equal(etapa.pct, 100);
  assert.equal(pbEvaluarSolicitud(2500, "1234567", "", "", codigos, hist, "2026-12-07").permitido, true);
  const mas = pbEvaluarSolicitud(2501, "1234567", "", "", codigos, hist, "2026-12-07");
  assert.equal(mas.permitido, false);
  assert.equal(mas.motivo, "tope");
  // Un día antes de los 6 meses, todavía no sube.
  const antes = pbTopePara("1234567", codigos, hist, "2026-11-30");
  assert.equal(antes.etapa, "construyendo");
  assert.equal(antes.tope, 700);
});

test("progresión a los 8 meses pagando a tiempo: Bueno, 5,5%, tope Bs 5.000", () => {
  const codigos = { "PB1-001": codigo({ m: 300, p: 1, emitido: "2026-04-01" }) };
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 300, p: 1, nv: "regular", f: "2026-05-01" }, [
        pago(1, "2026-05-01", "2026-05-01", 321),
      ]),
    },
  };
  const etapa = pbTopePara("1234567", codigos, hist, "2026-12-07");
  assert.equal(etapa.etapa, "bueno");
  assert.equal(etapa.tope, 5000);
  assert.equal(etapa.nivel, "bueno");
  assert.equal(etapa.meses, 8);
  assert.equal(pbEvaluarSolicitud(5000, "1234567", "", "", codigos, hist, "2026-12-07").permitido, true);
});

test("pagos atrasados: no hay progresión aunque pasen 8 meses", () => {
  const codigos = { "PB1-001": codigo({ m: 1000, p: 5, emitido: "2026-04-01" }) };
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 1000, p: 5, nv: "regular", f: "2026-05-01" }, [
        pago(1, "2026-05-01", "2026-05-01"),
        pago(2, "2026-06-01", "2026-06-01"),
        pago(3, "2026-07-01", "2026-07-01"),
        pago(4, "2026-08-01", "2026-08-01"),
        pago(5, "2026-09-01", "2026-09-10"), // tarde: 4 de 5 a tiempo = 80%
      ]),
    },
  };
  const etapa = pbTopePara("1234567", codigos, hist, "2026-12-07");
  assert.equal(etapa.pct, 80);
  assert.equal(etapa.etapa, "construyendo");
  assert.equal(etapa.tope, 700);
  // Sin ningún pago registrado tampoco se puede decir que paga a tiempo.
  const sinPagos = {
    clientes: { 1234567: cliente("1234567", { m: 300, p: 1, nv: "regular", f: "2026-05-01" }, []) },
  };
  const etapa2 = pbTopePara("1234567", codigos, sinPagos, "2026-12-07");
  assert.equal(etapa2.pct, null);
  assert.equal(etapa2.etapa, "construyendo");
});

test("préstamo vigente le gana a la progresión: aunque tenga 6 meses, no puede pedir otro", () => {
  const codigos = { "PB1-001": codigo({ m: 1000, p: 12, emitido: "2026-06-01" }) };
  const hist = {
    clientes: {
      1234567: cliente("1234567", { m: 1000, p: 12, nv: "regular", f: "2026-07-01" }, [
        pago(1, "2026-07-01", "2026-07-01"),
        pago(2, "2026-08-01", "2026-08-01"),
        pago(3, "2026-09-01", "2026-09-01"),
        pago(4, "2026-10-01", "2026-10-01"),
        pago(5, "2026-11-01", "2026-11-01"),
        pago(6, "2026-12-01", "2026-12-01"),
      ]),
    },
  };
  assert.equal(pbTopePara("1234567", codigos, hist, "2026-12-07").etapa, "progreso");
  const ev = pbEvaluarSolicitud(500, "1234567", "", "", codigos, hist, "2026-12-07");
  assert.equal(ev.permitido, false);
  assert.equal(ev.motivo, "vigente");
});

test("pbMesesEntre cuenta meses completos", () => {
  assert.equal(pbMesesEntre("2026-06-15", "2026-12-14"), 5);
  assert.equal(pbMesesEntre("2026-06-15", "2026-12-15"), 6);
  assert.equal(pbMesesEntre("2026-06-01", "2026-12-07"), 6);
  assert.equal(pbMesesEntre("2026-04-01", "2026-12-07"), 8);
  assert.equal(pbMesesEntre("2026-12-07", "2026-06-01"), 0);
});

test("pbTotalPlan coincide con la planilla (Bs 1.000 a 3 meses, Regular = Bs 1.140)", () => {
  assert.equal(pbTotalPlan(1000, 3, "regular"), 1140);
  assert.equal(pbTotalPlan(300, 1, "regular"), 321);
  assert.equal(pbTotalPlan(0, 3, "regular"), 0);
  assert.equal(pbTotalPlan(1000, 3, "inexistente"), 0);
});
