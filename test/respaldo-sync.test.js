// test/respaldo-sync.test.js — Cargar respaldo (fusión) + resguardo de
// sincronización (decisión de Yamal, 2026-12-08): los datos del dueño
// viven en la página vieja y hay que mudarlos a la del dominio sin
// borrar nada, y un servidor vacío no puede borrar nunca los datos
// del teléfono.
//
// Cubre:
// - la descarga del respaldo incluye la config (QR y WhatsApp)
// - el botón "Cargar respaldo" fusiona: une códigos, clientes, pagos,
//   comprobantes, firmas y eventos sin borrar ni duplicar lo local; un
//   respaldo viejo sin config no borra el qrVersion local; un archivo
//   inválido se rechaza sin cambiar nada; al terminar se sincroniza al
//   servidor (pbEnviarEstado)
// - el resguardo: estado vacío del servidor + datos locales -> se sube
//   lo local, no se borra; solo se aplica un estado del servidor más
//   nuevo que el local
// - la capa con servidor vive dentro del IIFE principal: antes de este
//   cambio moría con ReferenceError al arrancar (no veía codigosSave),
//   así que la sincronización no corría nunca y el servidor quedaba
//   vacío.
//
// Las regiones de public/index.html se corren en Node con un documento
// falso, como el arnés de test/solicitud-garante.test.js. Los valores
// que cruzan del reino del vm se comparan por JSON o con arreglos
// convertidos, porque deepStrictEqual distingue prototipos.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

function porJson(v) {
  return JSON.parse(JSON.stringify(v));
}

// --- Chequeos estáticos sobre la página --------------------------------

test("la descarga del respaldo incluye la config (QR y WhatsApp)", () => {
  assert.ok(
    html.includes("config: configData"),
    "el JSON del respaldo tiene que llevar la config"
  );
});

test("existe el botón Cargar respaldo junto a Descargar respaldo", () => {
  assert.ok(html.includes(">Cargar respaldo<"));
  assert.ok(html.includes('id="btnDescargarRespaldo"'));
  assert.ok(html.includes('id="histImportFile"'));
});

test("la capa con servidor vive dentro del IIFE principal", () => {
  const capa = html.indexOf("/* ===== Capa con servidor");
  assert.ok(capa !== -1, "no se encontró la capa con servidor");
  // El cierre del IIFE tiene que venir DESPUÉS de la capa: antes estaba
  // antes y la sincronización moría con ReferenceError al arrancar.
  const cierre = html.indexOf("})();", capa);
  assert.ok(cierre > capa, "el IIFE se cierra antes de la capa");
  const entreConsultaYCapa = html.slice(
    html.indexOf("consultaResultado.scrollIntoView"),
    capa
  );
  assert.ok(
    !entreConsultaYCapa.includes("})();"),
    "el IIFE no se puede cerrar entre la consulta y la capa"
  );
});

test("el resguardo de sincronización está en el código", () => {
  assert.ok(html.includes("function pbEstadoVacio"));
  assert.ok(html.includes("function pbTieneDatosLocales"));
  assert.ok(html.includes("res.version > PB_SERVIDOR.version"));
  assert.ok(!html.includes("res.version !== PB_SERVIDOR.version"));
});

// --- Arnés de documento falso ------------------------------------------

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

// --- Datos de prueba -----------------------------------------------------

function codigo(n, ci, m, p, nv, estado, firmado) {
  return {
    n, ci, m, p,
    nv: nv || "regular",
    f: "2026-12-05",
    g: "",
    db: "",
    dc: "",
    dt: "",
    dq: 0,
    sol: m,
    emitido: "2026-12-03",
    estado: estado || "emitido",
    firmado: firmado || "",
  };
}

function pago(id, cuota, monto) {
  return { id, cuota, venc: "2026-12-05", pago: "2026-12-05", monto };
}

function cliente(nombre, carnet, pagos) {
  return { nombre, carnet, plan: null, pagos: pagos || [] };
}

function respaldoBase() {
  return {
    app: "prestamos-balas",
    tipo: "historial-de-pagos",
    version: 5,
    clientes: {},
    codigos: {},
    comprobantes: { items: [] },
    firmas: {},
    firmasEventos: {},
  };
}

// --- Región de respaldo (fusión + descarga + carga) ----------------------

function prepararRespaldo() {
  const elementos = {};
  const llamadas = {
    descargar: [],
    guardarLocal: 0,
    aplicarConfig: 0,
    enviarEstado: 0,
    saves: [],
    renders: [],
  };
  const almacen = {};
  class Lector {
    readAsText(file) {
      this.result = file._contenido;
      if (this.onload) this.onload();
    }
  }
  const ctx = {
    console,
    document: {
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElemento(id);
        return elementos[id];
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      createElement() { return { style: {}, appendChild() {}, select() {} }; },
    },
    localStorage: {
      getItem(k) { return almacen[k] === undefined ? null : almacen[k]; },
      setItem(k, v) { almacen[k] = String(v); },
      removeItem(k) { delete almacen[k]; },
    },
    FileReader: Lector,
    descargarTexto(texto, nombre) {
      llamadas.descargar.push({ texto, nombre });
    },
    histBackupStatus: crearElemento("histBackupStatus"),
    codigosData: {},
    firmasData: {},
    firmasEventosData: {},
    compData: { items: [] },
    histData: { clientes: {} },
    configData: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
    codigosSave() { llamadas.saves.push("codigos"); },
    firmasSave() { llamadas.saves.push("firmas"); },
    firmasEventosSave() { llamadas.saves.push("firmasEventos"); },
    compSave() { llamadas.saves.push("comprobantes"); },
    histSave() { llamadas.saves.push("historial"); },
    configGuardarLocal() { llamadas.guardarLocal++; },
    configAplicar() { llamadas.aplicarConfig++; },
    renderCodigos() { llamadas.renders.push("codigos"); },
    renderHistorial() { llamadas.renders.push("historial"); },
    renderComprobantes() { llamadas.renders.push("comprobantes"); },
    renderReciboEstado() { llamadas.renders.push("recibo"); },
    renderFirmasEventos() { llamadas.renders.push("firmasEventos"); },
    pbEnviarEstado() { llamadas.enviarEstado++; },
  };
  vm.createContext(ctx);
  // Funciones puras de config (reales, de la página).
  const inicioCfg = html.indexOf("  var WA_MAX_NUMEROS = 5;");
  const finCfg = html.indexOf("  function pbFusionarConfig(servidor, cliente){", inicioCfg);
  assert.ok(inicioCfg !== -1 && finCfg > inicioCfg, "no se encontró la región de config");
  vm.runInContext(html.slice(inicioCfg, finCfg), ctx, { filename: "region-config.js" });
  // Ayudantes de fusión + descarga + carga.
  const inicio = html.indexOf("/* ---------- Respaldo: importar fusionando");
  const fin = html.indexOf(
    "  renderHistorial();\n  renderComprobantes();\n  renderReciboEstado();",
    inicio
  );
  assert.ok(inicio !== -1 && fin > inicio, "no se encontró la región de respaldo");
  vm.runInContext(html.slice(inicio, fin), ctx, { filename: "region-respaldo.js" });
  return { ctx, elementos, llamadas };
}

function cargarArchivo(elementos, contenido) {
  const input = elementos.histImportFile;
  input.files = [{ name: "respaldo.json", _contenido: contenido }];
  input.dispatch("change", {});
}

function respaldoViejoSinConfig() {
  const d = respaldoBase();
  d.clientes["222"] = cliente("Luis", "222", [pago("p-1", 1, 975)]);
  d.codigos["PB1-002"] = codigo("Luis", "222", 2000, 6, "regular");
  d.firmasEventos["PB1-002"] = { nombre: "Luis", fecha: "2026-12-07", hora: "10:00" };
  return d;
}

// --- Descarga del respaldo -----------------------------------------------

test("la descarga del respaldo incluye la config con el QR", () => {
  const { ctx, elementos, llamadas } = prepararRespaldo();
  ctx.configData = {
    whatsapp: ["17754008337"],
    qrVersion: "v-qr-nuevo",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-08T03:52:00.000Z",
  };
  ctx.codigosData = { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") };
  ctx.histData = { clientes: { 111: cliente("Ana", "111", []) } };
  elementos.btnDescargarRespaldo.dispatch("click", {});
  assert.equal(llamadas.descargar.length, 1);
  const bajado = JSON.parse(llamadas.descargar[0].texto);
  assert.equal(bajado.app, "prestamos-balas");
  assert.equal(bajado.tipo, "historial-de-pagos");
  assert.deepEqual(porJson(bajado.config), {
    whatsapp: ["17754008337"],
    qrVersion: "v-qr-nuevo",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-08T03:52:00.000Z",
  });
  assert.ok(bajado.codigos["PB1-001"]);
  assert.ok(bajado.clientes["111"]);
});

// --- Carga del respaldo: fusión ------------------------------------------

test("importar un respaldo viejo sin config no borra el qrVersion local", () => {
  const { ctx, elementos, llamadas } = prepararRespaldo();
  ctx.configData = {
    whatsapp: ["17754008337"],
    qrVersion: "v-qr-nuevo",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-08T03:52:00.000Z",
  };
  ctx.codigosData = { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") };
  ctx.histData = { clientes: { 111: cliente("Ana", "111", [pago("p-a1", 1, 500)]) } };
  cargarArchivo(elementos, JSON.stringify(respaldoViejoSinConfig()));
  // Lo local sigue y lo del archivo se suma.
  assert.ok(ctx.codigosData["PB1-001"], "el código local se perdió");
  assert.ok(ctx.codigosData["PB1-002"], "el código del respaldo no se cargó");
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
  assert.ok(ctx.histData.clientes["222"], "el cliente del respaldo no se cargó");
  assert.equal(ctx.configData.qrVersion, "v-qr-nuevo", "el QR local se borró");
  assert.deepEqual([...ctx.configData.whatsapp], ["17754008337"]);
  assert.ok(ctx.histBackupStatus.textContent.includes("1 código"));
  assert.ok(ctx.histBackupStatus.textContent.includes("1 cliente"));
  assert.ok(ctx.histBackupStatus.textContent.includes("1 pago"));
  assert.equal(llamadas.enviarEstado, 1, "al terminar tiene que sincronizar al servidor");
});

test("importar fusiona sin duplicar ni borrar: mismo préstamo, mismo pago, código repetido", () => {
  const { ctx, elementos } = prepararRespaldo();
  ctx.codigosData = {
    "PB1-001": codigo("Ana", "111", 1000, 6, "regular", "emitido", ""),
    "PB1-002": codigo("Carlos", "333", 500, 3, "malo", "emitido", ""),
  };
  ctx.histData = {
    clientes: { 111: cliente("Ana", "111", [pago("p-a1", 1, 500)]) },
  };
  ctx.compData = {
    items: [{ id: "c1", estado: "aprobado", monto: 500, thumb: "" }],
  };
  ctx.firmasData = {};
  ctx.firmasEventosData = {};
  const d = respaldoBase();
  // Mismo préstamo que PB1-001 pero firmado en el respaldo: se fusiona.
  d.codigos["PB1-001"] = codigo("Ana", "111", 1000, 6, "regular", "firmado", "2026-12-08");
  // Mismo código PB1-002 pero OTRO préstamo: se renombra, no se tira.
  d.codigos["PB1-002"] = codigo("Luis", "222", 2000, 6, "regular", "emitido", "");
  d.clientes["111"] = cliente("Ana", "111", [pago("p-a1", 1, 500), pago("p-a2", 2, 450)]);
  d.comprobantes = {
    items: [
      { id: "c1", estado: "pendiente", monto: 500, thumb: "" },
      { id: "c2", estado: "pendiente", monto: 300, thumb: "" },
    ],
  };
  d.firmas = { "PB1-001": "2026-12-08" };
  d.firmasEventos = {
    "PB1-001": { nombre: "Ana", fecha: "2026-12-08", hora: "09:00" },
  };
  cargarArchivo(elementos, JSON.stringify(d));
  // Mismo préstamo: gana el estado más avanzado (firmado) y queda un solo registro.
  assert.equal(ctx.codigosData["PB1-001"].estado, "firmado");
  assert.equal(ctx.codigosData["PB1-001"].firmado, "2026-12-08");
  assert.equal(Object.keys(ctx.codigosData).length, 3, "tienen que quedar 3 códigos");
  // El préstamo distinto con código repetido se guardó con otro número.
  assert.equal(ctx.codigosData["PB1-003"].n, "Luis");
  assert.ok(ctx.histBackupStatus.textContent.includes("con otro número"));
  // El pago p-a1 no se duplicó y el p-a2 se sumó.
  const pagos = ctx.histData.clientes["111"].pagos;
  assert.equal(pagos.length, 2);
  assert.equal(pagos.filter((p) => p.id === "p-a1").length, 1);
  assert.ok(pagos.some((p) => p.id === "p-a2"));
  // El comprobante c1 quedó aprobado (estado más avanzado) y c2 se sumó.
  assert.equal(ctx.compData.items.length, 2);
  assert.equal(ctx.compData.items.find((i) => i.id === "c1").estado, "aprobado");
  assert.ok(ctx.compData.items.some((i) => i.id === "c2"));
  // Firmas y eventos del mismo código se cargaron.
  assert.equal(ctx.firmasData["PB1-001"], "2026-12-08");
  assert.equal(ctx.firmasEventosData["PB1-001"].nombre, "Ana");
});

test("archivo inválido se rechaza con mensaje claro y no se cambia nada", () => {
  const { ctx, elementos } = prepararRespaldo();
  ctx.codigosData = { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") };
  ctx.histData = { clientes: { 111: cliente("Ana", "111", []) } };
  cargarArchivo(elementos, "esto no es json {");
  assert.ok(ctx.histBackupStatus.textContent.includes("no es un respaldo válido"));
  assert.ok(ctx.histBackupStatus.textContent.includes("No se cambió nada"));
  assert.deepEqual(Object.keys(ctx.codigosData), ["PB1-001"]);
  assert.deepEqual(Object.keys(ctx.histData.clientes), ["111"]);
  cargarArchivo(elementos, JSON.stringify({ app: "otra-app", clientes: {} }));
  assert.ok(ctx.histBackupStatus.textContent.includes("no es un respaldo de Préstamos Balas"));
  assert.deepEqual(Object.keys(ctx.codigosData), ["PB1-001"]);
  cargarArchivo(elementos, JSON.stringify({ app: "prestamos-balas", tipo: "historial-de-pagos", version: 9, clientes: {} }));
  assert.ok(ctx.histBackupStatus.textContent.includes("no reconoce"));
  assert.deepEqual(Object.keys(ctx.codigosData), ["PB1-001"]);
});

test("la config del respaldo se fusiona prefiriendo valores no vacíos", () => {
  const { ctx, elementos } = prepararRespaldo();
  ctx.configData = {
    whatsapp: ["17754008337"],
    qrVersion: "v-local",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-08T03:52:00.000Z",
  };
  // Respaldo con otro número y sin QR: se suman los números, el QR local queda.
  const d = respaldoBase();
  d.config = {
    whatsapp: ["59170000000"],
    qrVersion: "",
    qrVence: "",
    actualizadoEn: "2026-12-01T00:00:00.000Z",
  };
  cargarArchivo(elementos, JSON.stringify(d));
  assert.deepEqual([...ctx.configData.whatsapp].sort(), ["17754008337", "59170000000"]);
  assert.equal(ctx.configData.qrVersion, "v-local");
  // Respaldo con un QR más nuevo: gana el del respaldo.
  const d2 = respaldoBase();
  d2.config = {
    whatsapp: [],
    qrVersion: "v-archivo",
    qrVence: "2027-09-01",
    actualizadoEn: "2026-12-09T00:00:00.000Z",
  };
  cargarArchivo(elementos, JSON.stringify(d2));
  assert.equal(ctx.configData.qrVersion, "v-archivo");
  assert.equal(ctx.configData.qrVence, "2027-09-01");
  assert.ok(ctx.histBackupStatus.textContent.includes("Ajustes del negocio"));
});

// --- Resguardo de sincronización (capa con servidor) ----------------------

function prepararCapa(datosLocales) {
  const llamadas = [];
  let versionServidor = 0;
  let respuestaGet = null;
  const intervalos = [];
  const elementos = {};
  const ctx = {
    console,
    document: {
      visibilityState: "visible",
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElemento(id);
        return elementos[id];
      },
    },
    setTimeout(fn) { return 0; },
    setInterval(fn) { intervalos.push(fn); return 1; },
    fetch: async (url, opts) => {
      const metodo = (opts && opts.method) || "GET";
      const cuerpo = opts && opts.body ? JSON.parse(opts.body) : null;
      llamadas.push({ url, metodo, cuerpo: cuerpo ? porJson(cuerpo) : null });
      if (metodo === "POST") {
        versionServidor++;
        return {
          ok: true,
          json: async () => ({
            ok: true,
            version: versionServidor,
            codigos: cuerpo.codigos,
            firmas: cuerpo.firmas,
            firmasEventos: cuerpo.firmasEventos,
            comprobantes: cuerpo.comprobantes,
            historial: cuerpo.historial,
            config: cuerpo.config,
          }),
        };
      }
      return {
        ok: true,
        json: async () => JSON.parse(JSON.stringify(respuestaGet)),
      };
    },
    codigosData: {},
    firmasData: {},
    firmasEventosData: {},
    compData: { items: [] },
    histData: { clientes: {} },
    configData: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
    codigosSave() {},
    firmasSave() {},
    firmasEventosSave() {},
    compSave() {},
    histSave() {},
    configGuardarLocal() {},
    configAplicar() {},
    renderCodigos() {},
    renderFirmasEventos() {},
    renderHistorial() {},
    renderComprobantes() {},
    renderReciboEstado() {},
    completarEventosFirmaDesdeFirmas() {},
    pbNormalizarConfig(c) {
      if (!c || typeof c !== "object") return { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" };
      return {
        whatsapp: Array.isArray(c.whatsapp) ? [...c.whatsapp] : [],
        qrVersion: typeof c.qrVersion === "string" ? c.qrVersion : "",
        qrVence: typeof c.qrVence === "string" ? c.qrVence : "",
        actualizadoEn: typeof c.actualizadoEn === "string" ? c.actualizadoEn : "",
      };
    },
    pbFusionarConfig(s, c) {
      const n = ctx.pbNormalizarConfig;
      const a = n(s), b = n(c);
      return (b.actualizadoEn || "") > (a.actualizadoEn || "") ? b : a;
    },
  };
  if (datosLocales) {
    if (datosLocales.codigos) ctx.codigosData = datosLocales.codigos;
    if (datosLocales.histData) ctx.histData = datosLocales.histData;
    if (datosLocales.config) ctx.configData = datosLocales.config;
  }
  vm.createContext(ctx);
  const inicioCapa = html.indexOf("/* ===== Capa con servidor");
  const finCapa = html.indexOf("})();", inicioCapa);
  assert.ok(inicioCapa !== -1 && finCapa > inicioCapa, "no se encontró la capa con servidor");
  vm.runInContext(html.slice(inicioCapa, finCapa), ctx, { filename: "capa-servidor.js" });
  return {
    ctx,
    elementos,
    llamadas,
    intervalos,
    ponerRespuestaGet(res) { respuestaGet = res; },
    versionServidor() { return versionServidor; },
  };
}

async function esperar() {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

function estadoVacioServidor() {
  return {
    ok: true,
    version: 0,
    codigos: {},
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  };
}

test("al arrancar se manda lo local al servidor (la capa corre)", async () => {
  const { ctx, llamadas } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
    histData: { clientes: { 111: cliente("Ana", "111", []) } },
  });
  await esperar();
  const posts = llamadas.filter((l) => l.metodo === "POST");
  assert.equal(posts.length, 1, "al arrancar tiene que mandar el estado una vez");
  assert.equal(posts[0].url, "/api/estado");
  assert.ok(posts[0].cuerpo.codigos["PB1-001"], "el POST tiene que llevar los códigos locales");
  assert.ok(posts[0].cuerpo.historial.clientes["111"], "el POST tiene que llevar el historial local");
  assert.equal(ctx.PB_SERVIDOR.version, 1, "después del POST la versión local es la del servidor");
});

test("servidor vacío + datos locales: se sube lo local, no se borra nada", async () => {
  const { ctx, llamadas, intervalos, ponerRespuestaGet } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
    histData: { clientes: { 111: cliente("Ana", "111", [pago("p-a1", 1, 500)]) } },
  });
  await esperar();
  assert.equal(llamadas.filter((l) => l.metodo === "POST").length, 1);
  ponerRespuestaGet(estadoVacioServidor());
  intervalos[0](); // sondeo de los 30 segundos
  await esperar();
  // El teléfono no perdió nada.
  assert.ok(ctx.codigosData["PB1-001"], "el código local se borró con el estado vacío");
  assert.ok(ctx.histData.clientes["111"], "el cliente local se borró con el estado vacío");
  assert.equal(ctx.histData.clientes["111"].pagos.length, 1);
  // Y en vez de aplicar el vacío, subió lo local al servidor.
  assert.equal(
    llamadas.filter((l) => l.metodo === "POST").length,
    2,
    "con el servidor vacío tiene que mandar lo local"
  );
  const ultimoPost = llamadas.filter((l) => l.metodo === "POST").pop();
  assert.ok(ultimoPost.cuerpo.codigos["PB1-001"]);
});

test("solo se aplica un estado del servidor más nuevo que el local", async () => {
  const { ctx, llamadas, intervalos, ponerRespuestaGet } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
  });
  await esperar();
  assert.equal(ctx.PB_SERVIDOR.version, 1);
  // Versión igual (1): no se aplica aunque traiga otro código.
  ponerRespuestaGet({
    ok: true,
    version: 1,
    codigos: { "PB1-009": codigo("Luis", "222", 2000, 6, "regular") },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  });
  intervalos[0]();
  await esperar();
  assert.ok(ctx.codigosData["PB1-001"], "se aplicó un estado con versión igual");
  assert.ok(!ctx.codigosData["PB1-009"], "se aplicó un estado con versión igual");
  // Versión más vieja (0) con datos: tampoco se aplica.
  ponerRespuestaGet({
    ok: true,
    version: 0,
    codigos: { "PB1-009": codigo("Luis", "222", 2000, 6, "regular") },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  });
  intervalos[0]();
  await esperar();
  assert.ok(!ctx.codigosData["PB1-009"], "se aplicó un estado con versión más vieja");
  // Versión más nueva (2): sí se aplica.
  ponerRespuestaGet({
    ok: true,
    version: 2,
    codigos: { "PB1-009": codigo("Luis", "222", 2000, 6, "regular") },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  });
  intervalos[0]();
  await esperar();
  assert.ok(ctx.codigosData["PB1-009"], "no se aplicó el estado más nuevo");
  assert.equal(ctx.PB_SERVIDOR.version, 2);
  assert.equal(llamadas.filter((l) => l.metodo === "POST").length, 1, "el sondeo no tiene que mandar nada cuando aplica");
});

test("servidor vacío y teléfono vacío: no se rompe nada", async () => {
  const { ctx, intervalos, ponerRespuestaGet } = prepararCapa();
  await esperar();
  ponerRespuestaGet(estadoVacioServidor());
  intervalos[0]();
  await esperar();
  assert.deepEqual(porJson(ctx.codigosData), {});
  assert.deepEqual(porJson(ctx.histData), { clientes: {} });
});

// --- Historial: sin botón de guardar (solo respaldo) ---------------------
// Decisión de Yamal, 2026-12-08: los botones generales van SOLO al final
// de todo, en el pie. En Historial quedan solo "Descargar respaldo del
// historial" y "Cargar respaldo", que son respaldo, no guardar.

test("en Historial no hay botón de guardar: solo Descargar y Cargar respaldo", () => {
  assert.ok(!html.includes('id="btnGuardarServidor"'), "en Historial no tiene que haber botón Guardar en el servidor");
  assert.ok(!html.includes('id="guardarServidorStatus"'), "en Historial no tiene que haber línea de estado de guardado");
  assert.ok(!html.includes("function guardarEnServidor(btn, statusEl)"), "la función del botón viejo de Historial tiene que estar quitada");
  assert.ok(html.includes('id="btnDescargarRespaldo"'), "falta Descargar respaldo del historial");
  assert.ok(html.includes('id="histImportFile"'), "falta Cargar respaldo");
  assert.ok(html.includes('id="ultimoGuardado"'), "falta la línea Último guardado");
  assert.ok(html.includes("Último guardado: todavía no se guardó en el servidor."), "la línea tiene que empezar diciendo que todavía no se guardó");
});

function crearElementoStub(id) {
  const el = {
    id,
    // Texto por defecto del HTML de la página.
    textContent: id === "ultimoGuardado" ? "Último guardado: todavía no se guardó en el servidor." : "",
    disabled: false,
    value: "",
    listeners: {},
    addEventListener(tipo, fn) { el.listeners[tipo] = fn; },
    click() { if (el.listeners.click) el.listeners.click(); },
  };
  return el;
}

function prepararGuardar(datosLocales, opciones) {
  const opts = opciones || {};
  const llamadas = [];
  const intervalos = [];
  const elementos = {};
  const almacenLocal = {};
  let versionServidor = 0;
  let ultimoEstado = null;
  const ctx = {
    console,
    document: {
      visibilityState: "visible",
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElementoStub(id);
        return elementos[id];
      },
    },
    localStorage: {
      getItem(k) { return k in almacenLocal ? almacenLocal[k] : null; },
      setItem(k, v) { almacenLocal[k] = String(v); },
      removeItem(k) { delete almacenLocal[k]; },
    },
    setTimeout(fn) { return 0; },
    setInterval(fn) { intervalos.push(fn); return 1; },
    fetch: async (url, opt) => {
      const metodo = (opt && opt.method) || "GET";
      const cuerpo = opt && opt.body ? JSON.parse(opt.body) : null;
      llamadas.push({ url, metodo, cuerpo: cuerpo ? porJson(cuerpo) : null });
      if (metodo === "POST") {
        if (opts.fallaPost) throw new Error("no hay conexión con el servidor");
        versionServidor++;
        ultimoEstado = {
          ok: true,
          version: versionServidor,
          codigos: cuerpo.codigos,
          firmas: cuerpo.firmas,
          firmasEventos: cuerpo.firmasEventos,
          comprobantes: cuerpo.comprobantes,
          historial: cuerpo.historial,
          config: cuerpo.config,
        };
        return { ok: true, json: async () => JSON.parse(JSON.stringify(ultimoEstado)) };
      }
      if (opts.fallaGet) throw new Error("no hay conexión con el servidor");
      return {
        ok: true,
        json: async () => JSON.parse(JSON.stringify(ultimoEstado || estadoVacioServidor())),
      };
    },
    codigosData: {},
    firmasData: {},
    firmasEventosData: {},
    compData: { items: [] },
    histData: { clientes: {} },
    configData: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
    codigosSave() {},
    firmasSave() {},
    firmasEventosSave() {},
    compSave() {},
    histSave() {},
    configGuardarLocal() {},
    configAplicar() {},
    renderCodigos() {},
    renderFirmasEventos() {},
    renderHistorial() {},
    renderComprobantes() {},
    renderReciboEstado() {},
    completarEventosFirmaDesdeFirmas() {},
    pbNormalizarConfig(c) {
      if (!c || typeof c !== "object") return { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" };
      return {
        whatsapp: Array.isArray(c.whatsapp) ? [...c.whatsapp] : [],
        qrVersion: typeof c.qrVersion === "string" ? c.qrVersion : "",
        qrVence: typeof c.qrVence === "string" ? c.qrVence : "",
        actualizadoEn: typeof c.actualizadoEn === "string" ? c.actualizadoEn : "",
      };
    },
    pbFusionarConfig(s, c) {
      const n = ctx.pbNormalizarConfig;
      const a = n(s), b = n(c);
      return (b.actualizadoEn || "") > (a.actualizadoEn || "") ? b : a;
    },
  };
  if (datosLocales) {
    if (datosLocales.codigos) ctx.codigosData = datosLocales.codigos;
    if (datosLocales.firmas) ctx.firmasData = datosLocales.firmas;
    if (datosLocales.compData) ctx.compData = datosLocales.compData;
    if (datosLocales.histData) ctx.histData = datosLocales.histData;
    if (datosLocales.config) ctx.configData = datosLocales.config;
  }
  vm.createContext(ctx);
  const inicioCapa = html.indexOf("/* ===== Capa con servidor");
  const finCapa = html.indexOf("})();", inicioCapa);
  assert.ok(inicioCapa !== -1 && finCapa > inicioCapa, "no se encontró la capa con servidor");
  vm.runInContext(html.slice(inicioCapa, finCapa), ctx, { filename: "capa-servidor.js" });
  // En la página real estos elementos existen siempre en el DOM.
  ctx.document.getElementById("ultimoGuardado");
  ctx.document.getElementById("btnActualizarPaginaPie");
  ctx.document.getElementById("actualizarPaginaPieStatus");
  ctx.document.getElementById("btnGuardarYActualizarPie");
  ctx.document.getElementById("guardarYActualizarPieStatus");
  ctx.document.getElementById("qrGuardado");
  ctx.document.getElementById("waGuardado");
  ctx.document.getElementById("actualizadoSolo");
  const inicioGuardar = html.indexOf("/* Los botones generales viven SOLO al final de todo");
  const finGuardar = html.indexOf("/* Consulta del cliente:", inicioGuardar);
  assert.ok(inicioGuardar !== -1 && finGuardar > inicioGuardar, "no se encontraron los botones generales del final");
  vm.runInContext(html.slice(inicioGuardar, finGuardar), ctx, { filename: "guardar-servidor.js" });
  /* Simula que otro aparato guardó un estado nuevo en el servidor. */
  function ponerEstadoServidor(estado, version) {
    versionServidor = version;
    ultimoEstado = estado;
  }
  return { ctx, elementos, llamadas, intervalos, almacenLocal, ponerEstadoServidor };
}

function datosGuardar() {
  return {
    codigos: {
      "PB1-001": codigo("Ana", "111", 1000, 6, "regular"),
      "PB1-002": codigo("Carlos", "333", 500, 3, "malo"),
    },
    firmas: { "PB1-001": "2026-12-08" },
    compData: { items: [{ id: "c1", estado: "aprobado", monto: 500, thumb: "" }] },
    histData: { clientes: { 111: cliente("Ana", "111", [pago("p-a1", 1, 500)]) } },
    config: { whatsapp: ["17754008337"], qrVersion: "v-qr-nuevo", qrVence: "2027-08-01", actualizadoEn: "2026-12-08T03:52:00.000Z" },
  };
}

test("guardar y actualizar desde el pie: exitoso muestra confirmación con fecha, hora y cantidades", async () => {
  const { ctx, elementos, llamadas } = prepararGuardar(datosGuardar());
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("Guardado y actualizado el"), "falta la confirmación: " + texto);
  assert.match(texto, /Guardado y actualizado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:/, "la confirmación tiene que llevar fecha y hora");
  assert.ok(texto.includes("2 códigos"), "faltan los códigos: " + texto);
  assert.ok(texto.includes("1 firma"), "faltan las firmas: " + texto);
  assert.ok(texto.includes("1 comprobante"), "faltan los comprobantes: " + texto);
  assert.ok(texto.includes("1 cliente"), "faltan los clientes: " + texto);
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón quedó deshabilitado");
  assert.ok(elementos.ultimoGuardado.textContent.includes("Último guardado:"), "la línea Último guardado no se actualizó");
  assert.ok(elementos.ultimoGuardado.textContent.includes("2 códigos"), "la línea Último guardado no trae las cantidades");
  // Se mandó al servidor y después se verificó con GET.
  assert.ok(llamadas.some((l) => l.metodo === "POST"), "no se hizo el POST al servidor");
  assert.ok(llamadas.some((l) => l.metodo === "GET" && l.url === "/api/estado"), "no se verificó con GET /api/estado");
  // Nada local se perdió.
  assert.ok(ctx.codigosData["PB1-001"] && ctx.codigosData["PB1-002"]);
  assert.ok(ctx.histData.clientes["111"]);
  assert.equal(ctx.configData.qrVersion, "v-qr-nuevo");
});

test("guardar y actualizar desde el pie: servidor caído muestra el error y no borra nada local", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar(), { fallaPost: true });
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("No se pudo guardar y actualizar"), "falta el error claro: " + texto);
  assert.ok(texto.includes("no se borró nada"), "el error tiene que decir que nada se borró: " + texto);
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón quedó deshabilitado");
  assert.ok(elementos.ultimoGuardado.textContent.includes("todavía no se guardó"), "la línea Último guardado cambió sin haber guardado");
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"]);
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
  assert.equal(ctx.configData.qrVersion, "v-qr-nuevo", "el QR local se perdió");
});

test("guardar y actualizar desde el pie: verificación fallida muestra el error y no borra nada local", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar(), { fallaGet: true });
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("No se pudo guardar y actualizar"), "falta el error claro: " + texto);
  assert.ok(texto.includes("no se borró nada"), "el error tiene que decir que nada se borró: " + texto);
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón quedó deshabilitado");
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"]);
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
});

test("al arrancar, la línea Último guardado lee el servidor", async () => {
  const { elementos } = prepararGuardar(datosGuardar());
  await esperar();
  await esperar();
  // Sin fecha guardada antes: dice que el servidor ya tiene los datos, con cantidades.
  assert.ok(elementos.ultimoGuardado.textContent.includes("Último guardado:"), "la línea no se actualizó al arrancar");
  assert.ok(elementos.ultimoGuardado.textContent.includes("el servidor ya tiene tus datos"), "la línea no dice que el servidor tiene los datos: " + elementos.ultimoGuardado.textContent);
  assert.ok(elementos.ultimoGuardado.textContent.includes("2 códigos"), "la línea no trae las cantidades del servidor");
});

test("al arrancar con fecha guardada, la línea muestra esa fecha y hora", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar());
  // Fecha guardada en el teléfono (hora local 10:30 del 8 de diciembre).
  ctx.localStorage.setItem("pb_ultimo_guardado_v1", new Date(2026, 11, 8, 10, 30).toISOString());
  await esperar();
  await esperar();
  assert.ok(elementos.ultimoGuardado.textContent.includes("Último guardado: 08/12/2026 10:30"), "la línea no muestra la fecha guardada: " + elementos.ultimoGuardado.textContent);
  assert.ok(elementos.ultimoGuardado.textContent.includes("2 códigos"), "la línea no trae las cantidades del servidor");
});

// --- Botones generales SOLO al final de la página (footer) -------------
// Decisión de Yamal, 2026-12-08: los dos botones generales, solo para el
// dueño, al final de todo (junto al menú final del pie), para cambiar
// cualquier cosa (QR, números, códigos, pagos) y al final tocar un
// botón que lo manda todo al servidor y actualiza la página. Nada de
// botones en la sección Hoy ni en Historial.

test("botones generales: solo al final de la página, dentro del footer junto al menú final", () => {
  const iFooter = html.indexOf("<footer>");
  const iFootnav = html.indexOf('class="footnav"');
  const iCierreFooter = html.indexOf("</footer>", iFooter);
  assert.ok(iFooter !== -1 && iCierreFooter > iFooter, "falta el footer");
  const iAct = html.indexOf('id="btnActualizarPaginaPie"');
  const iGua = html.indexOf('id="btnGuardarYActualizarPie"');
  assert.ok(iAct !== -1, "no existe el botón Actualizar página del pie");
  assert.ok(iGua !== -1, "no existe el botón Guardar en servidor y actualizar página del pie");
  assert.ok(
    html.includes('id="btnActualizarPaginaPie">Actualizar página</button>'),
    "el botón del pie tiene que decir Actualizar página"
  );
  assert.ok(
    html.includes('id="btnGuardarYActualizarPie">Guardar en servidor y actualizar página</button>'),
    "el botón del pie tiene que decir Guardar en servidor y actualizar página"
  );
  [iAct, iGua].forEach((iBtn) => {
    const tag = html.slice(html.lastIndexOf("<button", iBtn), iBtn);
    assert.ok(tag.includes("owner-only"), "los botones del pie tienen que ser solo para el dueño (owner-only)");
    assert.ok(iBtn > iFooter && iBtn < iCierreFooter, "los botones generales tienen que vivir dentro del <footer>");
    assert.ok(iBtn > iFootnav, "los botones generales tienen que estar junto al menú final (después del footnav)");
  });
  assert.ok(html.includes('id="actualizarPaginaPieStatus"'), "falta la línea de estado de Actualizar página");
  assert.ok(html.includes('id="guardarYActualizarPieStatus"'), "falta la línea de estado de Guardar y actualizar");
  // Nada de botones generales en la sección Hoy ni en Historial.
  const inicioHoy = html.indexOf('<section id="resumen-hoy" class="owner-only">');
  const finHoy = html.indexOf("</section>", inicioHoy);
  assert.ok(inicioHoy !== -1 && finHoy > inicioHoy, "falta la sección de resumen Hoy");
  const secHoy = html.slice(inicioHoy, finHoy);
  assert.ok(!secHoy.includes("<button"), "en la sección Hoy no tiene que haber botones");
  assert.ok(secHoy.includes('id="resumenHoy"'), "falta el contenedor del resumen Hoy");
  assert.ok(secHoy.includes('id="actualizadoSolo"'), "falta la línea de Actualizado solo");
  assert.ok(!html.includes('id="btnGuardarServidor"'), "el botón de Historial tiene que estar quitado");
  assert.ok(!html.includes('id="btnActualizarPagina">'), "el botón de arriba tiene que estar quitado");
  assert.ok(!html.includes('id="btnGuardarYActualizar">'), "el botón de arriba tiene que estar quitado");
});

test("botón del pie Guardar y actualizar: guardar exitoso muestra confirmación y actualiza Último guardado", async () => {
  const { ctx, elementos, llamadas } = prepararGuardar(datosGuardar());
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("Guardado y actualizado el"), "falta la confirmación: " + texto);
  assert.match(texto, /Guardado y actualizado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:/, "la confirmación tiene que llevar fecha y hora");
  assert.ok(texto.includes("2 códigos"), "faltan los códigos: " + texto);
  assert.ok(texto.includes("1 firma"), "faltan las firmas: " + texto);
  assert.ok(texto.includes("1 comprobante"), "faltan los comprobantes: " + texto);
  assert.ok(texto.includes("1 cliente"), "faltan los clientes: " + texto);
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón quedó deshabilitado");
  assert.ok(elementos.ultimoGuardado.textContent.includes("Último guardado:"), "la línea Último guardado no se actualizó");
  assert.ok(elementos.ultimoGuardado.textContent.includes("2 códigos"), "la línea Último guardado no trae las cantidades");
  assert.ok(llamadas.some((l) => l.metodo === "POST"), "no se hizo el POST al servidor");
  assert.ok(llamadas.some((l) => l.metodo === "GET" && l.url === "/api/estado"), "no se verificó con GET /api/estado");
  // Nada local se perdió.
  assert.ok(ctx.codigosData["PB1-001"] && ctx.codigosData["PB1-002"]);
  assert.ok(ctx.histData.clientes["111"]);
  assert.equal(ctx.configData.qrVersion, "v-qr-nuevo");
});

test("botón del pie Guardar y actualizar: servidor caído muestra el error y no borra nada local", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar(), { fallaPost: true });
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("No se pudo guardar y actualizar"), "falta el error claro: " + texto);
  assert.ok(texto.includes("no se borró nada"), "el error tiene que decir que nada se borró: " + texto);
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón quedó deshabilitado");
  assert.ok(elementos.ultimoGuardado.textContent.includes("todavía no se guardó"), "la línea Último guardado cambió sin haber guardado");
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"]);
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
  assert.equal(ctx.configData.qrVersion, "v-qr-nuevo", "el QR local se perdió");
});

/* ===== Botones generales del final: Actualizar página y Guardar en
   servidor y actualizar página (solo dueño, al final de la página) ===== */

test("botones del final: la sección Hoy queda solo con información, sin botones", () => {
  const inicioBanner = html.indexOf('<div class="owner-banner"');
  const inicioSeccion = html.indexOf('<section id="resumen-hoy" class="owner-only">');
  const inicioMain = html.indexOf("<main>");
  assert.ok(inicioBanner !== -1, "falta el banner del dueño");
  assert.ok(inicioSeccion !== -1, "falta la sección de resumen Hoy");
  assert.ok(inicioSeccion > inicioBanner, "la sección Hoy tiene que ir después del banner del dueño");
  assert.ok(inicioMain !== -1 && inicioSeccion < inicioMain, "la sección Hoy tiene que ir al comienzo, antes del contenido principal");
  const seccion = html.slice(inicioSeccion, inicioMain);
  assert.ok(!seccion.includes("<button"), "en la sección Hoy no tiene que haber botones: solo información");
  assert.ok(seccion.includes('id="resumenHoy"'), "falta el contenedor del resumen Hoy");
  assert.ok(seccion.includes('id="actualizadoSolo"'), "falta la línea de Actualizado solo");
  // Los botones viven en el footer y usan las mismas funciones.
  assert.ok(html.includes('id="btnActualizarPaginaPie"'), "falta el botón Actualizar página del pie");
  assert.ok(html.includes('id="btnGuardarYActualizarPie"'), "falta el botón Guardar en servidor y actualizar página del pie");
  assert.ok(html.includes("actualizarDesdeServidor(btnActualizarPaginaPie, actualizarPaginaPieStatus)"), "el botón Actualizar del pie no usa la función de actualizar");
  assert.ok(html.includes("guardarYActualizar(btnGuardarYActualizarPie, guardarYActualizarPieStatus)"), "el botón Guardar y actualizar del pie no usa la función de guardar y actualizar");
});

test("actualizar página: ya al día, confirma con fecha y hora sin tocar nada", async () => {
  const { ctx, elementos, llamadas } = prepararGuardar(datosGuardar());
  await esperar();
  elementos.btnActualizarPaginaPie.click();
  await esperar();
  await esperar();
  const texto = elementos.actualizarPaginaPieStatus.textContent;
  assert.ok(texto.includes("Página actualizada el"), "falta la confirmación: " + texto);
  assert.match(texto, /Página actualizada el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "la confirmación tiene que llevar fecha y hora");
  assert.ok(texto.includes("ya tenías lo último"), "tiene que decir que ya tenía lo último: " + texto);
  assert.equal(elementos.btnActualizarPaginaPie.disabled, false, "el botón tiene que quedar habilitado");
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"], "no se tenía que tocar nada local");
  assert.ok(llamadas.some((l) => l.metodo === "GET"), "tiene que pedir el estado con GET");
});

test("actualizar página: versión más nueva del servidor se aplica", async () => {
  const { ctx, elementos, ponerEstadoServidor } = prepararGuardar(datosGuardar());
  await esperar();
  ponerEstadoServidor({
    ok: true,
    version: 2,
    codigos: {
      "PB1-001": codigo("Ana", "111", 1000, 6, "regular"),
      "PB1-009": codigo("Luis", "999", 700, 3, "malo"),
    },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  }, 2);
  elementos.btnActualizarPaginaPie.click();
  await esperar();
  await esperar();
  const texto = elementos.actualizarPaginaPieStatus.textContent;
  assert.ok(texto.includes("Página actualizada el"), "falta la confirmación: " + texto);
  assert.match(texto, /Página actualizada el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "la confirmación tiene que llevar fecha y hora");
  assert.ok(!texto.includes("ya tenías lo último"), "había una versión nueva, no tenía que decir que ya tenía lo último: " + texto);
  assert.ok(ctx.codigosData["PB1-009"], "el código nuevo del servidor no se aplicó");
  assert.equal(ctx.PB_SERVIDOR.version, 2, "la versión local tiene que quedar en 2");
});

test("actualizar página: servidor vacío no borra nada local", async () => {
  const { ctx, elementos, ponerEstadoServidor } = prepararGuardar(datosGuardar());
  await esperar();
  ponerEstadoServidor(estadoVacioServidor(), 0);
  elementos.btnActualizarPaginaPie.click();
  await esperar();
  await esperar();
  const texto = elementos.actualizarPaginaPieStatus.textContent;
  assert.ok(texto.includes("El servidor todavía no tiene datos"), "tiene que avisar que el servidor no tiene datos: " + texto);
  assert.ok(texto.includes("no se borró nada"), "tiene que decir que no se borró nada: " + texto);
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"], "un estado vacío del servidor no puede borrar lo local");
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
  assert.equal(elementos.btnActualizarPaginaPie.disabled, false, "el botón tiene que quedar habilitado");
});

test("actualizar página: GET caído muestra el error sin borrar nada", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar(), { fallaGet: true });
  await esperar();
  elementos.btnActualizarPaginaPie.click();
  await esperar();
  await esperar();
  const texto = elementos.actualizarPaginaPieStatus.textContent;
  assert.ok(texto.includes("No se pudo actualizar la página"), "falta el error en claro: " + texto);
  assert.ok(texto.includes("no se borró nada"), "el error tiene que decir que no se borró nada: " + texto);
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"], "nada local se tenía que perder");
  assert.equal(elementos.btnActualizarPaginaPie.disabled, false, "el botón tiene que quedar habilitado");
});

test("guardar y actualizar: envía lo local, verifica y confirma con fecha y hora", async () => {
  const { ctx, elementos, llamadas } = prepararGuardar(datosGuardar());
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("Guardado y actualizado el"), "falta la confirmación: " + texto);
  assert.match(texto, /Guardado y actualizado el \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:/, "la confirmación tiene que llevar fecha y hora");
  assert.ok(texto.includes("2 códigos"), "faltan los códigos: " + texto);
  assert.ok(texto.includes("1 firma"), "faltan las firmas: " + texto);
  assert.ok(texto.includes("1 comprobante"), "faltan los comprobantes: " + texto);
  assert.ok(texto.includes("1 cliente"), "faltan los clientes: " + texto);
  assert.ok(llamadas.some((l) => l.metodo === "POST"), "primero tiene que enviar lo local con POST");
  assert.ok(llamadas.some((l) => l.metodo === "GET"), "después tiene que verificar con GET");
  assert.ok(elementos.ultimoGuardado.textContent.includes("Último guardado: "), "la línea Último guardado tiene que actualizarse");
  assert.ok(!elementos.ultimoGuardado.textContent.includes("todavía no se guardó"), "la línea Último guardado tiene que mostrar la fecha");
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón tiene que quedar habilitado");
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"], "nada local se tenía que perder");
});

test("guardar y actualizar: POST caído muestra el error sin borrar nada", async () => {
  const { ctx, elementos } = prepararGuardar(datosGuardar(), { fallaPost: true });
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const texto = elementos.guardarYActualizarPieStatus.textContent;
  assert.ok(texto.includes("No se pudo guardar y actualizar"), "falta el error en claro: " + texto);
  assert.ok(texto.includes("no se borró nada"), "el error tiene que decir que no se borró nada: " + texto);
  assert.deepEqual(Object.keys(ctx.codigosData).sort(), ["PB1-001", "PB1-002"], "nada local se tenía que perder");
  assert.ok(ctx.histData.clientes["111"], "el cliente local se perdió");
  assert.equal(elementos.btnGuardarYActualizarPie.disabled, false, "el botón tiene que quedar habilitado");
});

/* ===== "Guardado en el servidor ✓" junto al QR y al WhatsApp ===== */

test("Guardado con fecha y hora junto al QR y al WhatsApp", () => {
  const inicioQr = html.indexOf('<details class="qr-admin owner-only" id="qrAdmin">');
  const finQr = html.indexOf("</details>", inicioQr);
  assert.ok(inicioQr !== -1 && finQr > inicioQr, "falta el panel de cambiar el QR");
  assert.ok(html.slice(inicioQr, finQr).includes('id="qrGuardado"'), "falta la línea Guardado junto al QR");
  const inicioWa = html.indexOf('<details class="qr-admin owner-only" id="waAdmin">');
  const finWa = html.indexOf("</details>", inicioWa);
  assert.ok(inicioWa !== -1 && finWa > inicioWa, "falta el panel de WhatsApp");
  assert.ok(html.slice(inicioWa, finWa).includes('id="waGuardado"'), "falta la línea Guardado junto al WhatsApp");
  assert.ok(html.includes("function pbMostrarGuardadoAjustes"), "falta la función que muestra Guardado junto al QR y al WhatsApp");
});

test("al sincronizar con el servidor, QR y WhatsApp muestran Guardado con fecha y hora", async () => {
  const { elementos } = prepararGuardar(datosGuardar());
  await esperar();
  const textoQr = elementos.qrGuardado.textContent;
  const textoWa = elementos.waGuardado.textContent;
  assert.ok(textoQr.includes("Guardado en el servidor ✓"), "junto al QR tiene que decir Guardado: " + textoQr);
  assert.match(textoQr, /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "junto al QR tiene que llevar fecha y hora: " + textoQr);
  assert.ok(textoWa.includes("Guardado en el servidor ✓"), "junto al WhatsApp tiene que decir Guardado: " + textoWa);
  assert.match(textoWa, /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "junto al WhatsApp tiene que llevar fecha y hora: " + textoWa);
});

test("al guardar a mano, QR y WhatsApp muestran Guardado con la fecha del guardado", async () => {
  const { elementos } = prepararGuardar(datosGuardar());
  await esperar();
  elementos.btnGuardarYActualizarPie.click();
  await esperar();
  await esperar();
  const textoQr = elementos.qrGuardado.textContent;
  const textoWa = elementos.waGuardado.textContent;
  assert.ok(textoQr.includes("Guardado en el servidor ✓"), "junto al QR tiene que decir Guardado: " + textoQr);
  assert.match(textoQr, /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "junto al QR tiene que llevar fecha y hora: " + textoQr);
  assert.ok(textoWa.includes("Guardado en el servidor ✓"), "junto al WhatsApp tiene que decir Guardado: " + textoWa);
  assert.match(textoWa, /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "junto al WhatsApp tiene que llevar fecha y hora: " + textoWa);
});

/* ===== La página se actualiza sola (sondeo) =============================
   Decisión de Yamal, 2026-12-08: la página se tiene que actualizar
   solita, sin apretar "Actualizar página". El sondeo de los 30 segundos
   trae lo último del servidor y lo aplica, y arriba, en el resumen Hoy,
   se ve "Actualizado solo: fecha y hora". */

test("la página se actualiza sola: el sondeo aplica la versión nueva sin tocar ningún botón", async () => {
  const { ctx, elementos, intervalos, ponerRespuestaGet } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
  });
  await esperar();
  ponerRespuestaGet({
    ok: true,
    version: 2,
    codigos: {
      "PB1-001": codigo("Ana", "111", 1000, 6, "regular"),
      "PB1-009": codigo("Luis", "999", 700, 3, "malo"),
    },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  });
  intervalos[0](); // sondeo de los 30 segundos, sin tocar ningún botón
  await esperar();
  assert.ok(ctx.codigosData["PB1-009"], "el sondeo no aplicó el estado más nuevo");
  assert.equal(ctx.PB_SERVIDOR.version, 2);
  const texto = elementos.actualizadoSolo.textContent;
  assert.ok(texto.includes("Actualizado solo:"), "falta la línea de Actualizado solo: " + texto);
  assert.match(texto, /Actualizado solo: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "la línea tiene que llevar fecha y hora: " + texto);
  assert.ok(texto.includes("se aplicaron cambios del servidor"), "tiene que decir que se aplicaron cambios: " + texto);
});

test("la página se actualiza sola: sin cambios nuevos, la hora se actualiza igual", async () => {
  const { ctx, elementos, intervalos, ponerRespuestaGet } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
  });
  await esperar();
  const antes = elementos.actualizadoSolo.textContent;
  assert.match(antes, /Actualizado solo: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "al arrancar ya tiene que haber una hora: " + antes);
  ponerRespuestaGet({
    ok: true,
    version: 1,
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" },
  });
  intervalos[0]();
  await esperar();
  assert.ok(ctx.codigosData["PB1-001"], "el sondeo sin cambios no tenía que tocar nada");
  const texto = elementos.actualizadoSolo.textContent;
  assert.match(texto, /Actualizado solo: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "la línea tiene que seguir con fecha y hora: " + texto);
  assert.ok(!texto.includes("se aplicaron cambios"), "sin cambios nuevos no tiene que decir que se aplicaron: " + texto);
});

test("la página se actualiza sola: sin conexión, la línea no miente", async () => {
  const { ctx, elementos, intervalos } = prepararCapa({
    codigos: { "PB1-001": codigo("Ana", "111", 1000, 6, "regular") },
  });
  await esperar();
  const antes = elementos.actualizadoSolo.textContent;
  assert.match(antes, /Actualizado solo: \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/, "al arrancar ya tiene que haber una hora: " + antes);
  // GET caído: el sondeo falla y la línea queda con la última hora buena.
  ctx.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    if (metodo === "GET") throw new Error("no hay conexión con el servidor");
    return { ok: true, json: async () => ({ ok: true, version: 1, codigos: {}, firmas: {}, firmasEventos: {}, comprobantes: { items: [] }, historial: { clientes: {} }, config: { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" } }) };
  };
  intervalos[0]();
  await esperar();
  assert.equal(elementos.actualizadoSolo.textContent, antes, "la línea cambió aunque el sondeo falló");
  assert.ok(ctx.codigosData["PB1-001"], "el código local se perdió con el sondeo fallido");
});

/* ===== El solId no se pierde al importar un respaldo =================
   Decisión de Yamal, 2026-12-08: las fotos de la solicitud quedan
   ligadas al código por su SOL-XXXXXX. Si el respaldo que se carga trae
   el solId vacío, el solId que ya tenía el código no se tiene que
   borrar, porque si no las fotos quedan huérfanas. */

test("la fusión de respaldo no borra el solId local cuando el respaldo trae vacío", () => {
  const { ctx } = prepararRespaldo();
  ctx.localFusion = {
    "PB1-003": Object.assign(codigo("Kevin Alejandro Vaca Balcazar", "11398002", 700, 3, "malo", "firmado", "2026-12-08"), { solId: "SOL-SB7U9F" }),
  };
  ctx.archivoFusion = {
    "PB1-003": Object.assign(codigo("Kevin Alejandro Vaca Balcazar", "11398002", 700, 3, "malo", "firmado", "2026-12-08"), { solId: "" }),
  };
  const fusionado = vm.runInContext("pbFusionarRespaldoCodigos(localFusion, archivoFusion);", ctx);
  assert.equal(fusionado.codigos["PB1-003"].solId, "SOL-SB7U9F", "el solId local se borró al importar un respaldo con solId vacío");
});

test("la fusión de respaldo trae el solId del archivo cuando el local no lo tiene", () => {
  const { ctx } = prepararRespaldo();
  ctx.localFusion = {
    "PB1-003": Object.assign(codigo("Kevin Alejandro Vaca Balcazar", "11398002", 700, 3, "malo", "firmado", "2026-12-08"), { solId: "" }),
  };
  ctx.archivoFusion = {
    "PB1-003": Object.assign(codigo("Kevin Alejandro Vaca Balcazar", "11398002", 700, 3, "malo", "firmado", "2026-12-08"), { solId: "SOL-SB7U9F" }),
  };
  const fusionado = vm.runInContext("pbFusionarRespaldoCodigos(localFusion, archivoFusion);", ctx);
  assert.equal(fusionado.codigos["PB1-003"].solId, "SOL-SB7U9F", "el solId del archivo no quedó en el código");
});
