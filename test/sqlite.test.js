// test/sqlite.test.js — Pruebas propias de la base SQLite en archivo.
// Esto es lo que hace que los datos sobrevivan reinicios y
// redespliegues en Railway: la base vive en un volumen (en local, en
// la carpeta datos/), no en la memoria del proceso.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  crearBase,
  iniciarEsquema,
  cargarEstado,
  guardarEstado,
  probarBase,
  cerrarBase,
  estadoVacio,
} = require("../db");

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

function carpetaTemporal() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "pb-sqlite-"));
}

test("los datos sobreviven al cerrar y volver a abrir el archivo", async (t) => {
  const dir = carpetaTemporal();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, "prestamos-balas.db");

  const base1 = crearBase(ruta);
  await iniciarEsquema(base1);
  const cliente = estadoVacio();
  cliente.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  const r1 = await guardarEstado(base1, cliente);
  assert.equal(r1.version, 1);
  cerrarBase(base1);

  // El archivo quedó en el disco: al abrirlo de nuevo está todo.
  assert.ok(fs.existsSync(ruta));
  const base2 = crearBase(ruta);
  await iniciarEsquema(base2);
  const leido = await cargarEstado(base2);
  assert.equal(leido.version, 1);
  assert.equal(leido.estado.codigos["PB1-001"].n, "Ana");
  assert.equal(leido.estado.codigos["PB1-001"].m, 1000);
  cerrarBase(base2);
});

test("la versión sigue subiendo después de reabrir", async (t) => {
  const dir = carpetaTemporal();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, "base.db");

  const b1 = crearBase(ruta);
  await iniciarEsquema(b1);
  const a = estadoVacio();
  a.codigos["PB1-001"] = codigo("Ana", "111", 1000);
  await guardarEstado(b1, a);
  cerrarBase(b1);

  const b2 = crearBase(ruta);
  await iniciarEsquema(b2);
  const b = estadoVacio();
  b.historial.clientes["222"] = {
    nombre: "Luis",
    carnet: "222",
    plan: null,
    pagos: [],
  };
  const r = await guardarEstado(b2, b);
  assert.equal(r.version, 2);
  assert.equal(r.estado.codigos["PB1-001"].n, "Ana");
  assert.equal(r.estado.historial.clientes["222"].nombre, "Luis");
  cerrarBase(b2);
});

test("la base se crea sola con su carpeta", async (t) => {
  const dir = carpetaTemporal();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, "sub", "carpeta", "base.db");
  const base = crearBase(ruta);
  await iniciarEsquema(base);
  assert.equal(probarBase(base), true);
  assert.ok(fs.existsSync(ruta));
  cerrarBase(base);
});

test("el modo WAL está activo en archivo", async (t) => {
  const dir = carpetaTemporal();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ruta = path.join(dir, "base.db");
  const base = crearBase(ruta);
  const fila = base.prepare("PRAGMA journal_mode").get();
  assert.equal(fila.journal_mode, "wal");
  cerrarBase(base);
});

test("crearBase con ruta vacía devuelve null (modo sin base)", () => {
  assert.equal(crearBase(""), null);
  assert.equal(crearBase(null), null);
});
