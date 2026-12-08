// test/ajustes-negocio.test.js — Ajustes del negocio guardados en el
// servidor: QR de pago y números de WhatsApp (decisión de Yamal,
// 2026-12-07). El dueño los cambia desde el panel y la página los
// muestra a todos automáticamente; antes el cambio solo vivía en el
// navegador de esa visita.
//
// Cubre: la config en el estado (vacía por defecto, se normaliza, la
// fusión se queda con la más reciente), el QR de pago en el servidor
// (subir, ver, reemplazar, borrar, rechazos) y que la página servida
// trae el código nuevo. La parte de la página en el navegador se
// prueba con un arnés de DOM mínimo más abajo en este mismo archivo.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  crearBase,
  iniciarEsquema,
  cerrarBase,
  configVacio,
  normalizarConfig,
  fusionarConfig,
  WA_MAX_NUMEROS,
} = require("../db");
const { crearApp } = require("../server");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

function imagenBase64(contenido, mime) {
  return (
    "data:" +
    mime +
    ";base64," +
    Buffer.from(contenido, "utf8").toString("base64")
  );
}

async function preparar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-ajustes-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = crearBase(":memory:");
  await iniciarEsquema(base);
  t.after(() => cerrarBase(base));
  const app = crearApp(base, { fotosDir: path.join(dir, "fotos") });
  const servidor = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  t.after(() => servidor.close());
  return {
    baseUrl: "http://127.0.0.1:" + servidor.address().port,
    dir,
  };
}

async function pedir(baseUrl, ruta, metodo, cuerpo) {
  const r = await fetch(baseUrl + ruta, {
    method: metodo || "GET",
    headers: { "Content-Type": "application/json" },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const texto = await r.text();
  let json = null;
  try {
    json = JSON.parse(texto);
  } catch (_) {}
  return { status: r.status, json, texto, headers: r.headers };
}

// --- Config pura (db.js) ----------------------------------------------

test("config vacía: sin números y sin QR (valores oficiales de la página)", () => {
  assert.deepEqual(configVacio(), {
    whatsapp: [],
    qrVersion: "",
    qrVence: "",
    actualizadoEn: "",
  });
  assert.equal(WA_MAX_NUMEROS, 5);
});

test("normalizarConfig: solo dígitos válidos, sin repetidos, máximo 5", () => {
  const c = normalizarConfig({
    whatsapp: [
      "+1 775 400 8337",
      "59170000000",
      "59170000000",
      "123",
      "1234567890123456",
      "59170000001",
      "59170000002",
      "59170000003",
      "59170000004",
    ],
    qrVersion: "123456",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-07T19:00:00.000Z",
    basura: true,
  });
  assert.deepEqual(c.whatsapp, [
    "17754008337",
    "59170000000",
    "59170000001",
    "59170000002",
    "59170000003",
  ]);
  assert.equal(c.qrVersion, "123456");
  assert.equal(c.qrVence, "2027-08-01");
  assert.equal(c.actualizadoEn, "2026-12-07T19:00:00.000Z");
  assert.equal(c.basura, undefined);
});

test("normalizarConfig: fecha de vencimiento con otra forma se descarta", () => {
  assert.equal(normalizarConfig({ qrVence: "01/08/2027" }).qrVence, "");
  assert.equal(normalizarConfig({ qrVence: "2027-8-1" }).qrVence, "");
  assert.equal(normalizarConfig({ qrVence: "2027-08-01" }).qrVence, "2027-08-01");
  assert.deepEqual(normalizarConfig(null), configVacio());
  assert.deepEqual(normalizarConfig("texto"), configVacio());
});

test("fusionarConfig: gana la más reciente; en empate gana el servidor", () => {
  const vieja = {
    whatsapp: ["17754008337"],
    qrVersion: "1",
    qrVence: "",
    actualizadoEn: "2026-12-07T18:00:00.000Z",
  };
  const nueva = {
    whatsapp: ["17754008337", "59170000000"],
    qrVersion: "2",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-07T19:00:00.000Z",
  };
  assert.deepEqual(fusionarConfig(vieja, nueva), nueva);
  assert.deepEqual(fusionarConfig(nueva, vieja), nueva);
  assert.deepEqual(fusionarConfig(nueva, nueva), nueva);
  // Sin fecha en ninguna: gana el servidor.
  assert.deepEqual(
    fusionarConfig(
      { whatsapp: ["11111111"], actualizadoEn: "" },
      { whatsapp: ["22222222"], actualizadoEn: "" }
    ).whatsapp,
    ["11111111"]
  );
});

// --- Config en el estado (API) -----------------------------------------

test("estado nuevo trae config vacía (valores oficiales)", async (t) => {
  const { baseUrl } = await preparar(t);
  const r = await pedir(baseUrl, "/api/estado");
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.config, configVacio());
});

test("guardar config por /api/estado y leerla después en otro aparato", async (t) => {
  const { baseUrl } = await preparar(t);
  const config = {
    whatsapp: ["17754008337", "59170000000"],
    qrVersion: "1799999999999",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-07T19:10:00.000Z",
  };
  const guardado = await pedir(baseUrl, "/api/estado", "POST", {
    codigos: {},
    firmas: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config,
  });
  assert.equal(guardado.status, 200);
  assert.deepEqual(guardado.json.config, config);

  const leido = await pedir(baseUrl, "/api/estado");
  assert.deepEqual(leido.json.config, config);
});

test("una config vieja no tapa a la nueva (aparato desactualizado)", async (t) => {
  const { baseUrl } = await preparar(t);
  const nueva = {
    whatsapp: ["17754008337", "59170000000"],
    qrVersion: "2",
    qrVence: "",
    actualizadoEn: "2026-12-07T19:10:00.000Z",
  };
  await pedir(baseUrl, "/api/estado", "POST", { config: nueva });
  // Otro aparato manda su config vieja (sin saber de la nueva).
  const vieja = {
    whatsapp: ["17754008337"],
    qrVersion: "1",
    qrVence: "",
    actualizadoEn: "2026-12-07T18:00:00.000Z",
  };
  const res = await pedir(baseUrl, "/api/estado", "POST", { config: vieja });
  assert.deepEqual(res.json.config, nueva);
});

test("una config nueva reemplaza a la vieja", async (t) => {
  const { baseUrl } = await preparar(t);
  await pedir(baseUrl, "/api/estado", "POST", {
    config: {
      whatsapp: ["17754008337"],
      qrVersion: "1",
      qrVence: "",
      actualizadoEn: "2026-12-07T18:00:00.000Z",
    },
  });
  const res = await pedir(baseUrl, "/api/estado", "POST", {
    config: {
      whatsapp: ["59170000000"],
      qrVersion: "",
      qrVence: "",
      actualizadoEn: "2026-12-07T19:00:00.000Z",
    },
  });
  assert.deepEqual(res.json.config.whatsapp, ["59170000000"]);
  assert.equal(res.json.config.qrVersion, "");
});

test("config inválida por la API se normaliza, no se guarda rota", async (t) => {
  const { baseUrl } = await preparar(t);
  const res = await pedir(baseUrl, "/api/estado", "POST", {
    config: {
      whatsapp: ["no-es-numero", "17754008337"],
      qrVersion: 123,
      qrVence: "ayer",
      actualizadoEn: "2026-12-07T19:00:00.000Z",
    },
  });
  assert.deepEqual(res.json.config.whatsapp, ["17754008337"]);
  assert.equal(res.json.config.qrVersion, "");
  assert.equal(res.json.config.qrVence, "");
});

// --- QR de pago en el servidor ------------------------------------------

test("subir un QR y verlo después por /api/qr-pago", async (t) => {
  const { baseUrl } = await preparar(t);
  const contenido = "qr-nuevo-de-prueba";
  const r = await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: imagenBase64(contenido, "image/jpeg"),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.url, "/api/qr-pago");
  assert.ok(/^\d+$/.test(r.json.version), "la versión es un número");

  const bajada = await fetch(baseUrl + "/api/qr-pago");
  assert.equal(bajada.status, 200);
  assert.equal(bajada.headers.get("content-type"), "image/jpeg");
  assert.equal(await bajada.text(), contenido);
});

test("sin QR guardado, /api/qr-pago devuelve 404", async (t) => {
  const { baseUrl } = await preparar(t);
  const r = await fetch(baseUrl + "/api/qr-pago");
  assert.equal(r.status, 404);
  assert.equal((await r.json()).ok, false);
});

test("volver a subir el QR reemplaza al anterior (PNG sobre JPG)", async (t) => {
  const { baseUrl, dir } = await preparar(t);
  await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: imagenBase64("primero", "image/jpeg"),
  });
  const segundo = await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: imagenBase64("segundo", "image/png"),
  });
  assert.equal(segundo.status, 200);

  const bajada = await fetch(baseUrl + "/api/qr-pago");
  assert.equal(bajada.headers.get("content-type"), "image/png");
  assert.equal(await bajada.text(), "segundo");

  // Queda un solo archivo vigente en la carpeta del QR.
  const archivos = fs.readdirSync(path.join(dir, "qr-pago"));
  assert.deepEqual(archivos, ["qr-pago.png"]);
});

test("contenido que no es imagen se rechaza en /api/qr-pago", async (t) => {
  const { baseUrl } = await preparar(t);
  const r = await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: "data:text/plain;base64," + Buffer.from("hola").toString("base64"),
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.ok, false);

  const sinFoto = await pedir(baseUrl, "/api/qr-pago", "POST", {});
  assert.equal(sinFoto.status, 400);
});

test("QR demasiado grande se rechaza con 413", async (t) => {
  const { baseUrl } = await preparar(t);
  const grande = Buffer.alloc(3 * 1024 * 1024 + 1, 0).toString("base64");
  const r = await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: "data:image/jpeg;base64," + grande,
  });
  assert.equal(r.status, 413);
  assert.equal(r.json.ok, false);
});

test("borrar el QR (DELETE) vuelve a dejar 404", async (t) => {
  const { baseUrl } = await preparar(t);
  await pedir(baseUrl, "/api/qr-pago", "POST", {
    foto: imagenBase64("qr", "image/jpeg"),
  });
  assert.equal((await fetch(baseUrl + "/api/qr-pago")).status, 200);
  const borrado = await pedir(baseUrl, "/api/qr-pago", "DELETE");
  assert.equal(borrado.status, 200);
  assert.equal(borrado.json.ok, true);
  assert.equal((await fetch(baseUrl + "/api/qr-pago")).status, 404);
  // Borrar de nuevo no es error.
  assert.equal((await pedir(baseUrl, "/api/qr-pago", "DELETE")).status, 200);
});

// --- La página en el navegador (arnés de DOM mínimo) ------------------
// La página es un solo <script> grande y no hay navegador en este
// entorno, así que la región del script que maneja los ajustes (del
// bloque puro al final del panel de WhatsApp) más la capa con
// servidor se corren en Node con un documento falso: así se verifica
// de verdad que los números se ven, que quitar uno lo esconde y que
// el QR subido queda guardado.

const vm = require("node:vm");

const INICIO_PURO = "/* == inicio ajustes del negocio";
const FIN_PURO = "/* == fin ajustes del negocio == */";
const INICIO_REGION = INICIO_PURO;
const FIN_REGION = 'document.getElementById("btnDownload")';
const INICIO_CAPA = "/* ===== Capa con servidor";

function extraerBloquePuro() {
  const inicio = html.indexOf(INICIO_PURO);
  const fin = html.indexOf(FIN_PURO);
  assert.ok(inicio !== -1 && fin > inicio, "no se encontró el bloque puro");
  return html.slice(inicio, fin + FIN_PURO.length);
}

test("bloque puro de la página: normalizar y fusionar como en db.js", () => {
  const trozo = extraerBloquePuro();
  const pagina = new Function(
    trozo +
      "\nreturn { pbConfigVacia, pbNumeroWhatsAppValido, pbNormalizarConfig, pbFusionarConfig, pbFechaBonita, WA_MAX_NUMEROS };"
  )();
  assert.equal(pagina.WA_MAX_NUMEROS, WA_MAX_NUMEROS);
  const muestras = [
    { whatsapp: ["+1 775 400 8337", "59170000000", "59170000000", "12"], qrVersion: "9", qrVence: "2027-08-01", actualizadoEn: "2026-12-07T19:00:00.000Z" },
    { whatsapp: ["no-es-numero"], qrVersion: 5, qrVence: "01/08/2027", actualizadoEn: "" },
    null,
    {},
  ];
  muestras.forEach((m) => {
    assert.deepEqual(pagina.pbNormalizarConfig(m), normalizarConfig(m));
  });
  const s = { whatsapp: ["11111111"], qrVersion: "1", qrVence: "", actualizadoEn: "2026-12-07T18:00:00.000Z" };
  const c = { whatsapp: ["22222222"], qrVersion: "2", qrVence: "2027-08-01", actualizadoEn: "2026-12-07T19:00:00.000Z" };
  assert.deepEqual(pagina.pbFusionarConfig(s, c), fusionarConfig(s, c));
  assert.deepEqual(pagina.pbFusionarConfig(c, s), fusionarConfig(c, s));
  assert.equal(pagina.pbNumeroWhatsAppValido("17754008337"), true);
  assert.equal(pagina.pbNumeroWhatsAppValido("123"), false);
  assert.equal(pagina.pbFechaBonita("2027-08-01"), "01/08/2027");
  assert.equal(pagina.pbFechaBonita(""), "");
});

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
    href: "",
    src: "",
    target: "",
    rel: "",
    open: false,
    files: null,
    addEventListener(type, fn) {
      (this._listeners[type] = this._listeners[type] || []).push(fn);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    removeAttribute() {},
    setAttribute() {},
    scrollIntoView() {},
    dispatch(type, ev) {
      (this._listeners[type] || []).forEach((fn) => fn.call(this, ev || {}));
    },
  };
  Object.defineProperty(el, "textContent", {
    get() { return this._text; },
    set(v) { this._text = String(v); },
  });
  Object.defineProperty(el, "innerHTML", {
    get() { return this._html; },
    set(v) {
      this._html = String(v);
      if (v === "") this.children = [];
    },
  });
  return el;
}

function prepararPagina(semilla, respuestaEstado) {
  const elementos = {};
  const almacen = new Map();
  if (semilla) {
    Object.keys(semilla).forEach((k) => almacen.set(k, semilla[k]));
  }
  const llamadasFetch = [];
  const respuesta = respuestaEstado || {
    ok: true,
    version: 1,
    codigos: {},
    firmas: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: configVacio(),
  };
  const ctx = {
    console,
    setTimeout() { return 0; },
    setInterval() { return 0; },
    localStorage: {
      getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
      setItem: (k, v) => almacen.set(k, String(v)),
      removeItem: (k) => almacen.delete(k),
    },
    document: {
      visibilityState: "visible",
      getElementById(id) {
        if (!elementos[id]) elementos[id] = crearElemento(id);
        return elementos[id];
      },
      createElement(tag) {
        if (tag === "canvas") {
          return {
            width: 0,
            height: 0,
            getContext: () => ({ drawImage() {} }),
            toDataURL: () => "data:image/jpeg;base64,QUJDRUZHQ0g=",
          };
        }
        return crearElemento("");
      },
      createTextNode(text) {
        return { nodeType: 3, textContent: text, children: [] };
      },
      querySelectorAll() { return []; },
    },
    URL: {
      createObjectURL: () => "blob:falso",
      revokeObjectURL() {},
    },
    Image: class {
      constructor() {
        this.width = 800;
        this.height = 600;
        this.onload = null;
        this.onerror = null;
      }
      set src(v) {
        this._src = v;
        if (this.onload) this.onload();
      }
      get src() { return this._src; }
    },
    fetch: async (url, opts) => {
      llamadasFetch.push({ url, opts });
      if (url === "/api/qr-pago" && opts && opts.method === "POST") {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, url: "/api/qr-pago", version: "1799999999999" }),
        };
      }
      if (url === "/api/qr-pago" && opts && opts.method === "DELETE") {
        return { ok: true, status: 200, json: async () => ({ ok: true }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => JSON.parse(JSON.stringify(respuesta)),
      };
    },
    // La capa con servidor envuelve estas funciones; acá son no-ops.
    codigosSave() {},
    firmasSave() {},
    firmasEventosSave() {},
    compSave() {},
    histSave() {},
    renderCodigos() {},
    renderFirmasEventos() {},
    renderHistorial() {},
    renderComprobantes() {},
    renderReciboEstado() {},
    // completarEventosFirmaDesdeFirmas vive en la sección de firmas
    // (fuera de la región); acá es un no-op.
    completarEventosFirmaDesdeFirmas() {},
    // Colecciones del estado: viven fuera de la región, acá se ponen
    // vacías para que la capa las pueda leer y escribir.
    codigosData: {},
    firmasData: {},
    firmasEventosData: {},
    compData: { items: [] },
    histData: { clientes: {} },
  };
  vm.createContext(ctx);
  const inicio = html.indexOf(INICIO_REGION);
  const fin = html.indexOf(FIN_REGION, inicio);
  assert.ok(inicio !== -1 && fin > inicio, "no se encontró la región de ajustes");
  vm.runInContext(html.slice(inicio, fin), ctx, { filename: "region-ajustes.js" });
  const inicioCapa = html.indexOf(INICIO_CAPA);
  /* La capa termina antes del cierre del IIFE que la envuelve: la capa
     vive dentro del IIFE principal (desde 2026-12-08, para que la
     sincronización vea los datos del teléfono) y el `})();` final no
     forma parte de la región. */
  const finCapa = html.indexOf("})();", inicioCapa);
  assert.ok(inicioCapa !== -1 && finCapa > inicioCapa, "no se encontró la capa");
  vm.runInContext(html.slice(inicioCapa, finCapa), ctx, { filename: "capa-servidor.js" });
  return { ctx, elementos, almacen, llamadasFetch };
}

async function esperar() {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

function numerosDeContacto(elementos) {
  const extra = elementos.waContactExtra;
  const enlaces = [];
  (extra.children || []).forEach((hijo) => {
    if (hijo.href) enlaces.push(hijo.href);
  });
  return enlaces;
}

// La lista vive en el reino del vm: se pasa a un arreglo de este
// reino antes de comparar (deepStrictEqual distingue prototipos).
function whats(ctx) {
  return [...ctx.configData.whatsapp];
}

test("vista de cliente sin ajustes: valores oficiales", async () => {
  const { ctx, elementos } = prepararPagina();
  await esperar();
  assert.equal(elementos.waContactNum.textContent, "+1 775 400 8337");
  assert.equal(elementos.waContactLink.href, "https://wa.me/17754008337");
  assert.deepEqual(numerosDeContacto(elementos), []);
  assert.ok(
    elementos.qrImg.src.indexOf("data:image/jpeg;base64,") === 0,
    "el QR es el oficial"
  );
  assert.ok(elementos.qrExpiry.textContent.indexOf("01/08/2027") !== -1);
  assert.equal(elementos.waDestinoNum.textContent, "+1 775 400 8337");
  assert.equal(elementos.btnWhats.href.indexOf("https://wa.me/17754008337"), 0);
  // La lista del panel muestra el oficial sin botón para quitar.
  const filas = elementos.waListaAdmin.children;
  assert.equal(filas.length, 1);
  assert.equal(filas[0].children[0].textContent, "+1 775 400 8337 (principal)");
  assert.equal(filas[0].children.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.configData)), configVacio());
});

test("vista de cliente con dos números: se ven los dos", async () => {
  const config = {
    whatsapp: ["17754008337", "59170000000"],
    qrVersion: "",
    qrVence: "",
    actualizadoEn: "2026-12-07T19:00:00.000Z",
  };
  const { elementos } = prepararPagina({
    pb_config_v1: JSON.stringify(config),
  });
  await esperar();
  assert.equal(elementos.waContactNum.textContent, "+1 775 400 8337");
  assert.deepEqual(numerosDeContacto(elementos), ["https://wa.me/59170000000"]);
  const extraFuerte = elementos.waContactExtra.children[1].children[0];
  assert.equal(extraFuerte.textContent, "+591 700 00000");
  assert.equal(elementos.waAdminActual.textContent, "+1 775 400 8337, +591 700 00000");
  const filas = elementos.waListaAdmin.children;
  assert.equal(filas.length, 2);
  assert.equal(filas[0].children[0].textContent, "+1 775 400 8337 (principal)");
  assert.equal(filas[1].children[0].textContent, "+591 700 00000");
  assert.equal(filas[1].children[1].textContent, "Quitar");
  // Los botones de aviso apuntan al principal.
  assert.equal(elementos.btnWhats.href.indexOf("https://wa.me/17754008337"), 0);
});

test("agregar un número desde el panel y quitarlo después", async () => {
  const { ctx, elementos } = prepararPagina();
  await esperar();
  elementos.waInput.value = "+591 700 00000";
  elementos.btnWaApply.dispatch("click");
  // Al agregar el primero, la lista parte del oficial: queda primero.
  assert.deepEqual(whats(ctx), ["17754008337", "59170000000"]);
  assert.equal(elementos.waContactNum.textContent, "+1 775 400 8337");
  assert.deepEqual(numerosDeContacto(elementos), ["https://wa.me/59170000000"]);
  // Al momento dice que está guardando; cuando queda en el servidor,
  // ahí mismo se ve "Guardado en el servidor ✓" con fecha y hora.
  assert.equal(
    elementos.waAdminStatus.textContent,
    "Número agregado: guardando en el servidor…"
  );
  await esperar();
  assert.equal(
    elementos.waAdminStatus.textContent,
    "Número agregado: ya se ve en la página para todos."
  );
  assert.match(
    elementos.waGuardado.textContent,
    /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/,
    "junto al WhatsApp tiene que decir Guardado en el servidor con fecha y hora: " + elementos.waGuardado.textContent
  );

  // Agregar el oficial de nuevo: ya está en la lista.
  elementos.waInput.value = "17754008337";
  elementos.btnWaApply.dispatch("click");
  assert.equal(elementos.waAdminStatus.textContent, "Ese número ya está en la lista.");
  assert.deepEqual(whats(ctx), ["17754008337", "59170000000"]);

  // Quitar el segundo número (botón Quitar de la segunda fila).
  const filas = elementos.waListaAdmin.children;
  assert.equal(filas.length, 2);
  filas[1].children[1].dispatch("click");
  assert.deepEqual(whats(ctx), ["17754008337"]);
  assert.deepEqual(numerosDeContacto(elementos), []);
  assert.equal(
    elementos.waAdminStatus.textContent,
    "Número quitado: guardando en el servidor…"
  );
  await esperar();
  assert.equal(
    elementos.waAdminStatus.textContent,
    "Número quitado: ya no se ve en la página."
  );
  assert.match(
    elementos.waGuardado.textContent,
    /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/,
    "después de quitar, junto al WhatsApp tiene que decir Guardado en el servidor: " + elementos.waGuardado.textContent
  );

  // Quitar el oficial deja la lista vacía y vuelve el oficial por defecto.
  elementos.waListaAdmin.children[0].children[1].dispatch("click");
  assert.deepEqual(whats(ctx), []);
  assert.equal(elementos.waContactNum.textContent, "+1 775 400 8337");

  // Restaurar: vuelve el oficial.
  elementos.btnWaRestore.dispatch("click");
  assert.deepEqual(whats(ctx), []);
  assert.equal(elementos.waContactNum.textContent, "+1 775 400 8337");
});

test("al subir el QR, junto al QR se ve Guardado en el servidor con fecha y hora", async () => {
  const { elementos } = prepararPagina();
  await esperar();
  elementos.qrExpiryInput.value = "2027-08-01";
  elementos.qrFile.files = [{ type: "image/jpeg", name: "qr-nuevo.jpg" }];
  elementos.qrFile.dispatch("change");
  await esperar();
  assert.equal(
    elementos.qrAdminStatus.textContent,
    "QR guardado en el servidor: ya se ve para todos."
  );
  assert.match(
    elementos.qrGuardado.textContent,
    /Guardado en el servidor ✓ \d{2}\/\d{2}\/\d{4} \d{2}:\d{2}/,
    "junto al QR tiene que decir Guardado en el servidor con fecha y hora: " + elementos.qrGuardado.textContent
  );
  // El panel de cambiar el QR no se cierra solo al subir: ahí mismo se
  // ve el guardado, sin tener que volver a abrirlo.
  assert.ok(
    !html.includes('document.getElementById("qrAdmin").open = false;'),
    "al subir el QR el panel no se tiene que cerrar solo"
  );
});

test("subir un QR desde el panel: queda guardado y se ve en la vista", async () => {
  const { ctx, elementos, llamadasFetch } = prepararPagina();
  await esperar();
  elementos.qrExpiryInput.value = "2027-08-01";
  elementos.qrFile.files = [{ type: "image/jpeg", name: "qr-nuevo.jpg" }];
  elementos.qrFile.dispatch("change");
  await esperar();
  const subidas = llamadasFetch.filter((l) => l.url === "/api/qr-pago");
  assert.equal(subidas.length, 1);
  assert.equal(subidas[0].opts.method, "POST");
  const cuerpo = JSON.parse(subidas[0].opts.body);
  assert.ok(cuerpo.foto.indexOf("data:image/jpeg;base64,") === 0);
  assert.ok(ctx.configData.qrVersion.length > 0, "la versión quedó guardada");
  assert.equal(ctx.configData.qrVence, "2027-08-01");
  assert.equal(elementos.qrImg.src, "/api/qr-pago?v=" + ctx.configData.qrVersion);
  assert.ok(elementos.qrExpiry.textContent.indexOf("01/08/2027") !== -1);
  assert.equal(
    elementos.qrAdminStatus.textContent,
    "QR guardado en el servidor: ya se ve para todos."
  );
  // La config quedó en este teléfono para el próximo arranque.
  assert.equal(
    JSON.parse(ctx.localStorage.getItem("pb_config_v1")).qrVersion,
    ctx.configData.qrVersion
  );
});

test("restaurar el QR oficial borra el del servidor y la config", async () => {
  const config = {
    whatsapp: [],
    qrVersion: "1799999999999",
    qrVence: "2027-08-01",
    actualizadoEn: "2026-12-07T19:00:00.000Z",
  };
  const { ctx, elementos, llamadasFetch } = prepararPagina({
    pb_config_v1: JSON.stringify(config),
  });
  await esperar();
  assert.equal(elementos.qrImg.src, "/api/qr-pago?v=1799999999999");
  elementos.btnQrRemove.dispatch("click");
  await esperar();
  assert.ok(
    llamadasFetch.some((l) => l.url === "/api/qr-pago" && l.opts.method === "DELETE"),
    "se pidió borrar el QR del servidor"
  );
  assert.equal(ctx.configData.qrVersion, "");
  assert.equal(ctx.configData.qrVence, "");
  assert.ok(elementos.qrImg.src.indexOf("data:image/jpeg;base64,") === 0);
  assert.ok(elementos.qrExpiry.textContent.indexOf("01/08/2027") !== -1);
});

test("la config nueva del servidor se aplica y la vieja no tapa la local", async () => {
  const { ctx, elementos } = prepararPagina({
    pb_config_v1: JSON.stringify({
      whatsapp: ["59170000000"],
      qrVersion: "",
      qrVence: "",
      actualizadoEn: "2026-12-07T19:00:00.000Z",
    }),
  });
  await esperar();
  assert.equal(elementos.waContactNum.textContent, "+591 700 00000");

  // Llega una config más nueva del servidor (otro aparato agregó un número).
  ctx.pbAplicarEstado({
    codigos: {},
    firmas: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: {
      whatsapp: ["59170000000", "59170000001"],
      qrVersion: "1799999999999",
      qrVence: "2027-08-01",
      actualizadoEn: "2026-12-07T20:00:00.000Z",
    },
    version: 2,
  });
  assert.deepEqual(whats(ctx), ["59170000000", "59170000001"]);
  assert.equal(elementos.qrImg.src, "/api/qr-pago?v=1799999999999");
  assert.deepEqual(numerosDeContacto(elementos), ["https://wa.me/59170000001"]);

  // Llega una config vieja (aparato desactualizado): no tapa la nueva.
  ctx.pbAplicarEstado({
    codigos: {},
    firmas: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: {
      whatsapp: ["17754008337"],
      qrVersion: "",
      qrVence: "",
      actualizadoEn: "2026-12-07T18:00:00.000Z",
    },
    version: 3,
  });
  assert.deepEqual(whats(ctx), ["59170000000", "59170000001"]);
  assert.equal(elementos.qrImg.src, "/api/qr-pago?v=1799999999999");
});

test("la página servida trae los endpoints y el panel de ajustes", async (t) => {
  const { baseUrl } = await preparar(t);
  const pagina = await (await fetch(baseUrl + "/")).text();
  assert.ok(pagina.indexOf("/api/qr-pago") !== -1, "falta /api/qr-pago");
  assert.ok(pagina.indexOf("waListaAdmin") !== -1, "falta la lista de números");
  assert.ok(pagina.indexOf("Agregar número") !== -1, "falta agregar número");
  assert.ok(
    pagina.indexOf("pbNormalizarConfig") !== -1,
    "falta el bloque puro de config"
  );
  assert.ok(pagina.indexOf("waContactExtra") !== -1, "falta números extra");
  assert.ok(
    pagina.indexOf("config: configData") !== -1,
    "falta config en el envío del estado"
  );
});
