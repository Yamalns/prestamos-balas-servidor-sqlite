// test/servidor.test.js — Pruebas del servidor con una base SQLite en
// memoria (node:sqlite). Cubre la API (/api/salud, /api/estado) y que
// la página se sirva con la capa del servidor puesta.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  crearBase,
  iniciarEsquema,
  cargarEstado,
  guardarEstado,
  estadoVacio,
  cerrarBase,
} = require("../db");
const { crearApp } = require("../server");

function codigo(n, ci, m) {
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
    estado: "emitido",
    firmado: "",
  };
}

async function prepararBase() {
  const base = crearBase(":memory:");
  await iniciarEsquema(base);
  return base;
}

test("la base arranca vacía y la versión sube con cada escritura", async () => {
  const base = await prepararBase();
  const inicio = await cargarEstado(base);
  assert.deepEqual(inicio.estado, estadoVacio());
  assert.equal(inicio.version, 0);

  const cliente = estadoVacio();
  cliente.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  const r1 = await guardarEstado(base, cliente);
  assert.equal(r1.version, 1);
  assert.equal(r1.estado.codigos["PB1-001"].n, "Ana");

  const r2 = await guardarEstado(base, estadoVacio());
  assert.equal(r2.version, 2);
  assert.equal(r2.estado.codigos["PB1-001"].n, "Ana"); // nada se pierde
  cerrarBase(base);
});

test("dos escrituras seguidas fusionan sin perder registros", async () => {
  const base = await prepararBase();
  const a = estadoVacio();
  a.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  await guardarEstado(base, a);
  const b = estadoVacio();
  b.historial.clientes["222"] = {
    nombre: "Luis",
    carnet: "222",
    plan: null,
    pagos: [{ id: "p1", cuota: 1, venc: "2026-12-05", pago: "2026-12-03", monto: 500 }],
  };
  const r = await guardarEstado(base, b);
  assert.equal(r.estado.codigos["PB1-001"].n, "Ana");
  assert.equal(r.estado.historial.clientes["222"].nombre, "Luis");
  cerrarBase(base);
});

test("la API responde y la página se sirve", async () => {
  const base = await prepararBase();
  const app = crearApp(base);
  const servidor = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  const baseUrl = "http://127.0.0.1:" + servidor.address().port;
  try {
    const salud = await (await fetch(baseUrl + "/api/salud")).json();
    assert.equal(salud.ok, true);
    assert.equal(salud.base, true);

    const vacio = await (await fetch(baseUrl + "/api/estado")).json();
    assert.equal(vacio.ok, true);
    assert.equal(vacio.version, 0);
    assert.deepEqual(vacio.codigos, {});

    const cliente = estadoVacio();
    cliente.codigos["PB1-001"] = codigo("Ana", "111", 1000);
    const guardado = await (
      await fetch(baseUrl + "/api/estado", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cliente),
      })
    ).json();
    assert.equal(guardado.ok, true);
    assert.equal(guardado.version, 1);
    assert.equal(guardado.codigos["PB1-001"].n, "Ana");

    const leido = await (await fetch(baseUrl + "/api/estado")).json();
    assert.equal(leido.codigos["PB1-001"].n, "Ana");

    const pagina = await (await fetch(baseUrl + "/")).text();
    assert.ok(pagina.indexOf("Préstamos Balas") !== -1);
    assert.ok(pagina.indexOf("DOMINIO_OFICIAL") !== -1);
    assert.ok(pagina.indexOf("/api/estado") !== -1);
    assert.ok(pagina.indexOf("¿A dónde te depositamos el préstamo?") !== -1);
  } finally {
    servidor.close();
    cerrarBase(base);
  }
});

test("sin base de datos, la página se sirve y la API avisa 503", async () => {
  const app = crearApp(null);
  const servidor = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  const baseUrl = "http://127.0.0.1:" + servidor.address().port;
  try {
    const salud = await (await fetch(baseUrl + "/api/salud")).json();
    assert.equal(salud.ok, true);
    assert.equal(salud.base, false);

    const estado = await fetch(baseUrl + "/api/estado");
    assert.equal(estado.status, 503);

    const pagina = await (await fetch(baseUrl + "/")).text();
    assert.ok(pagina.indexOf("Préstamos Balas") !== -1);
  } finally {
    servidor.close();
  }
});
