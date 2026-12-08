// test/firmas.test.js — Notificación de firma solo para el dueño
// (decisión de Yamal, 2026-12-08).
//
// Cuando un cliente firma su planilla con su código, queda un evento
// { nombre, fecha, hora } guardado con su código en el estado
// sincronizado con el servidor, para que el dueño lo vea desde
// cualquier aparato en la sección «Firmas» (detrás del PIN). El
// problema que resuelve: a veces el cliente dice «ya firmé» pero el
// dueño no ve la planilla firmada; con esto la ve en el sistema.
//
// Cubre: los eventos en el estado (vacíos por defecto, se normalizan,
// la fusión se queda con el más antiguo), el viaje por la API
// (/api/estado) y que la sección «Firmas» sea solo de dueño: está
// detrás de la clase owner-only, que la página esconde en la vista de
// cliente. La parte de la página en el navegador se prueba con los
// chequeos estáticos de abajo (la sección, el enlace del nav y la
// llamada al registrar el evento en el handler de firma).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  crearBase,
  iniciarEsquema,
  cerrarBase,
  estadoVacio,
  normalizarEstado,
  fusionarEstado,
  normalizarFirmasEventos,
  fusionarFirmasEventos,
} = require("../db");
const { crearApp } = require("../server");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

async function preparar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-firmas-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = crearBase(":memory:");
  await iniciarEsquema(base);
  t.after(() => cerrarBase(base));
  const app = crearApp(base, { fotosDir: path.join(dir, "fotos") });
  const servidor = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  t.after(() => servidor.close());
  return { baseUrl: "http://127.0.0.1:" + servidor.address().port };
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
  return { status: r.status, json, texto };
}

// --- Eventos de firma en el estado (db.js) ----------------------------

test("el estado vacío trae firmasEventos vacío", () => {
  assert.deepEqual(estadoVacio().firmasEventos, {});
});

test("normalizarFirmasEventos: guarda los válidos y descarta lo roto", () => {
  assert.deepEqual(normalizarFirmasEventos(null), {});
  assert.deepEqual(normalizarFirmasEventos("nada"), {});
  assert.deepEqual(
    normalizarFirmasEventos({
      "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
      "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "" },
    }),
    {
      "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
      "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "" },
    }
  );
  // Fecha con otro formato, código con otro formato y nombre que no es
  // texto se descartan.
  assert.deepEqual(
    normalizarFirmasEventos({
      "PB1-007": { nombre: "Rosa María", fecha: "08/12/2026", hora: "07:15" },
      "PB-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "07:15" },
      "PB1-009": { nombre: 123, fecha: "2026-12-08", hora: "07:15" },
    }),
    {}
  );
  // La hora que sobra (más de 5 caracteres) no pasa.
  assert.deepEqual(
    normalizarFirmasEventos({
      "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15:30" },
    }),
    {}
  );
});

test("normalizarEstado acepta firmasEventos y sigue aceptando estados viejos sin esa clave", () => {
  const conEventos = normalizarEstado({
    codigos: {},
    firmas: {},
    firmasEventos: { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } },
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: {},
  });
  assert.deepEqual(conEventos.firmasEventos, {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
  });
  assert.deepEqual(normalizarEstado({ codigos: {}, firmas: {} }).firmasEventos, {});
  assert.deepEqual(normalizarEstado(null).firmasEventos, {});
});

test("fusionarFirmasEventos: une los dos lados y queda el evento más antiguo por código", () => {
  const servidor = { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } };
  const cliente = {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-09", hora: "09:00" },
    "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "10:00" },
  };
  assert.deepEqual(fusionarFirmasEventos(servidor, cliente), {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
    "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "10:00" },
  });
  // En empate de fecha y hora gana el del servidor.
  assert.deepEqual(
    fusionarFirmasEventos(
      { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } },
      { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } }
    ),
    { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } }
  );
  // Un evento con hora le gana a uno sin hora del mismo día (el sin
  // hora es un completado desde una firma vieja).
  assert.deepEqual(
    fusionarFirmasEventos(
      { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "" } },
      { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } }
    ),
    { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } }
  );
});

test("fusionarEstado incluye los eventos de firma", () => {
  const { estado } = fusionarEstado(
    { codigos: {}, firmas: {}, firmasEventos: {}, comprobantes: { items: [] }, historial: { clientes: {} }, config: {} },
    { codigos: {}, firmas: {}, firmasEventos: { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } }, comprobantes: { items: [] }, historial: { clientes: {} }, config: {} }
  );
  assert.deepEqual(estado.firmasEventos, {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
  });
});

// --- Viaje por la API ---------------------------------------------------

test("los eventos de firma suben y bajan por /api/estado, y el más antiguo gana", async (t) => {
  const { baseUrl } = await preparar(t);
  const evento = { "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" } };
  const subido = await pedir(baseUrl, "/api/estado", "POST", {
    codigos: {}, firmas: {}, firmasEventos: evento,
    comprobantes: { items: [] }, historial: { clientes: {} }, config: {},
  });
  assert.equal(subido.status, 200);
  assert.deepEqual(subido.json.firmasEventos, evento);
  const leido = await pedir(baseUrl, "/api/estado", "GET");
  assert.deepEqual(leido.json.firmasEventos, evento);
  // Otro aparato manda el mismo código con fecha posterior: queda el
  // primero (el más antiguo), y el código nuevo se agrega.
  const segundo = await pedir(baseUrl, "/api/estado", "POST", {
    codigos: {}, firmas: {},
    firmasEventos: {
      "PB1-007": { nombre: "Rosa María", fecha: "2026-12-09", hora: "09:00" },
      "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "10:00" },
    },
    comprobantes: { items: [] }, historial: { clientes: {} }, config: {},
  });
  assert.deepEqual(segundo.json.firmasEventos, {
    "PB1-007": { nombre: "Rosa María", fecha: "2026-12-08", hora: "07:15" },
    "PB1-008": { nombre: "Juan Perez", fecha: "2026-12-08", hora: "10:00" },
  });
});

// --- La sección «Firmas» es solo de dueño -------------------------------

test("la sección Firmas existe, es owner-only y la lista vive adentro", () => {
  const inicio = html.indexOf('<section id="firmas" class="owner-only"');
  assert.ok(inicio !== -1, "falta la sección <section id=\"firmas\" class=\"owner-only\">");
  const cierre = html.indexOf("</section>", inicio);
  assert.ok(cierre > inicio, "la sección Firmas no tiene cierre");
  const seccion = html.slice(inicio, cierre);
  assert.ok(seccion.includes('id="firmasLista"'), "la lista de firmas tiene que vivir dentro de la sección Firmas");
  assert.ok(seccion.includes('id="firmasVacio"'), "el aviso de lista vacía tiene que vivir dentro de la sección Firmas");
  assert.ok(seccion.includes("ya firmé"), "falta la explicación de cuándo el cliente dice que ya firmó");
  // El botón para ver la planilla firmada lo arma el render de la
  // lista (en el script), no el HTML estático.
  assert.ok(html.includes("Ver planilla firmada"), "falta el botón para ver la planilla firmada");
  // El enlace del nav también es solo de dueño.
  assert.ok(
    html.includes('<a href="#firmas" class="owner-only">Firmas</a>'),
    "falta el enlace Firmas en el nav, con clase owner-only"
  );
});

test("la notificación de firma NO se ve en la vista de cliente", () => {
  // La página esconde todo lo owner-only por defecto y solo lo muestra
  // con body.owner-mode (modo dueño detrás del PIN): es el mismo
  // mecanismo que ya usan Aprobación e Historial.
  assert.ok(html.includes(".owner-only{display:none !important}"), "falta la regla que esconde lo owner-only");
  assert.ok(
    html.includes("body.owner-mode section.owner-only"),
    "falta la regla que muestra las secciones owner-only solo en modo dueño"
  );
  // La lista de firmas no aparece en ninguna sección de cliente:
  // solo existe una vez en toda la página, dentro de la sección
  // owner-only de Firmas.
  const veces = (html.match(/id="firmasLista"/g) || []).length;
  assert.equal(veces, 1, "firmasLista debería existir una sola vez, dentro de la sección solo de dueño");
  const vecesVacio = (html.match(/id="firmasVacio"/g) || []).length;
  assert.equal(vecesVacio, 1, "firmasVacio debería existir una sola vez, dentro de la sección solo de dueño");
});

test("al firmar, el handler registra el evento de firma (nombre, fecha y hora)", () => {
  assert.ok(
    html.includes('registrarEventoFirma(codigo, reg ? reg.n : "")'),
    "el handler de firma tiene que registrar el evento con el nombre del cliente"
  );
  assert.ok(html.includes("firmasEventos: firmasEventosData"), "el estado que sube al servidor tiene que llevar los eventos de firma");
  assert.ok(html.includes("FIRMAS_EVENTOS_KEY"), "falta la clave de guardado local de los eventos de firma");
});
