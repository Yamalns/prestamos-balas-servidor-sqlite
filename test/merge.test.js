// test/merge.test.js — Pruebas de la fusión del estado (db.fusionarEstado).
// La fusión es la pieza que evita perder datos cuando dos aparatos
// escriben a la vez: une códigos, firmas, comprobantes e historial
// sin tirar ningún registro.
const test = require("node:test");
const assert = require("node:assert/strict");
const { fusionarEstado, estadoVacio, normalizarEstado } = require("../db");

function codigo(n, ci, m, estado) {
  return {
    n,
    ci,
    m,
    p: 6,
    nv: "regular",
    f: "2026-12-05",
    g: "",
    db: "",
    dc: "",
    dt: "",
    dq: 0,
    sol: m,
    emitido: "2026-12-03",
    estado: estado || "emitido",
    firmado: "",
  };
}

test("une códigos de los dos lados sin perder ninguno", () => {
  const s = estadoVacio();
  s.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  const c = estadoVacio();
  c.codigos["PB1-002"] = codigo("Luis", "222", 2000);
  const { estado } = fusionarEstado(s, c);
  assert.equal(Object.keys(estado.codigos).length, 2);
  assert.equal(estado.codigos["PB1-001"].n, "Ana");
  assert.equal(estado.codigos["PB1-002"].n, "Luis");
});

test("el mismo préstamo: gana el estado más avanzado y la firma más antigua", () => {
  const s = estadoVacio();
  s.codigos["PB1-001"] = Object.assign(codigo("Ana", "111", 1000, "firmado"), {
    firmado: "2026-12-04",
  });
  const c = estadoVacio();
  c.codigos["PB1-001"] = codigo("Ana", "111", 1000, "emitido");
  const { estado } = fusionarEstado(s, c);
  assert.equal(estado.codigos["PB1-001"].estado, "firmado");
  assert.equal(estado.codigos["PB1-001"].firmado, "2026-12-04");
});

test("dos préstamos distintos con el mismo código: el del cliente se renombra, no se tira", () => {
  const s = estadoVacio();
  s.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  const c = estadoVacio();
  c.codigos["PB1-001"] = codigo("Luis", "222", 2000);
  const { estado, renombrados } = fusionarEstado(s, c);
  assert.equal(estado.codigos["PB1-001"].n, "Ana");
  assert.equal(renombrados["PB1-001"], "PB1-002");
  assert.equal(estado.codigos["PB1-002"].n, "Luis");
});

test("firmas: unión y fecha más antigua", () => {
  const s = estadoVacio();
  s.firmas["PB1-001"] = "2026-12-04";
  const c = estadoVacio();
  c.firmas["PB1-001"] = "2026-12-03";
  c.firmas["PB1-002"] = "2026-12-05";
  const { estado } = fusionarEstado(s, c);
  assert.equal(estado.firmas["PB1-001"], "2026-12-03");
  assert.equal(estado.firmas["PB1-002"], "2026-12-05");
});

test("comprobantes: el mismo hash no se duplica y aprobado gana a pendiente", () => {
  const s = estadoVacio();
  s.comprobantes.items.push({
    id: "c1",
    nombre: "Ana",
    ci: "111",
    codigo: "PB1-001",
    cuota: 1,
    monto: 500,
    fecha: "2026-12-03",
    hash: "abc.123.999",
    huella: "foto.jpg|999",
    thumb: "",
    estado: "pendiente",
  });
  const c = estadoVacio();
  c.comprobantes.items.push({
    id: "c2",
    nombre: "Ana",
    ci: "111",
    codigo: "PB1-001",
    cuota: 1,
    monto: 500,
    fecha: "2026-12-03",
    hash: "abc.123.999",
    huella: "foto.jpg|999",
    thumb: "data:image/jpeg;base64,MINIATURA",
    estado: "aprobado",
    num: "PB-20261203-120000",
  });
  const { estado } = fusionarEstado(s, c);
  assert.equal(estado.comprobantes.items.length, 1);
  assert.equal(estado.comprobantes.items[0].estado, "aprobado");
  assert.equal(estado.comprobantes.items[0].num, "PB-20261203-120000");
  assert.equal(estado.comprobantes.items[0].thumb, "data:image/jpeg;base64,MINIATURA");
});

test("historial: une clientes y pagos por id sin duplicar", () => {
  const s = estadoVacio();
  s.historial.clientes["111"] = {
    nombre: "Ana",
    carnet: "111",
    plan: null,
    pagos: [{ id: "p1", cuota: 1, venc: "2026-12-05", pago: "2026-12-03", monto: 500 }],
  };
  const c = estadoVacio();
  c.historial.clientes["111"] = {
    nombre: "Ana",
    carnet: "111",
    plan: null,
    pagos: [
      { id: "p1", cuota: 1, venc: "2026-12-05", pago: "2026-12-03", monto: 500 },
      { id: "p2", cuota: 2, venc: "2027-01-05", pago: "2027-01-04", monto: 500 },
    ],
  };
  c.historial.clientes["222"] = {
    nombre: "Luis",
    carnet: "222",
    plan: null,
    pagos: [],
  };
  const { estado } = fusionarEstado(s, c);
  assert.equal(Object.keys(estado.historial.clientes).length, 2);
  assert.equal(estado.historial.clientes["111"].pagos.length, 2);
});

test("estado roto del cliente no rompe el del servidor", () => {
  const s = estadoVacio();
  s.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  const { estado } = fusionarEstado(s, {
    codigos: "basura",
    firmas: null,
    comprobantes: { items: "no-es-arreglo" },
    historial: {},
  });
  assert.equal(estado.codigos["PB1-001"].n, "Ana");
  assert.deepEqual(estado.comprobantes, { items: [] });
});

test("normalizarEstado con null devuelve el estado vacío", () => {
  assert.deepEqual(normalizarEstado(null), estadoVacio());
  assert.deepEqual(normalizarEstado("texto"), estadoVacio());
});
