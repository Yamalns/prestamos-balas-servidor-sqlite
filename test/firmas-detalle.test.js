/* Pruebas de la sección Firmas (firmados sin evento, detalle clicable
   con historial y fotos) y del resumen "Hoy" del dueño.
   Corren slices reales de public/index.html en una VM con un DOM falso:
   no hay jsdom en el proyecto, igual que en los demás tests. */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");

async function esperar() {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

function hoyISOReal() {
  const d = new Date();
  return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
}

function isoMasDias(base, n) {
  const p = base.split("-");
  const d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
  return d.toISOString().slice(0, 10);
}

function codigo(n, ci, m, p, nv, estado, firmado, extra) {
  return Object.assign({
    n, ci, m, p,
    nv: nv || "regular",
    f: "2026-12-05",
    g: "",
    db: "", dc: "", dt: "", dq: 0,
    sol: m,
    emitido: "2026-12-03",
    estado: estado || "emitido",
    firmado: firmado || "",
  }, extra || {});
}

function pago(id, cuota, monto, venc, pagoFecha) {
  return { id, cuota, venc, pago: pagoFecha, monto };
}

function cliente(nombre, carnet, plan, pagos) {
  return { nombre, carnet, plan: plan || null, pagos: pagos || [] };
}

/* ---- DOM falso ---- */

function crearElementoGenerico(id) {
  const el = {
    id,
    textContent: "",
    innerHTML: "",
    hidden: false,
    value: "",
    style: {},
    listeners: {},
    addEventListener(tipo, fn) { el.listeners[tipo] = fn; },
    click() { if (el.listeners.click) el.listeners.click(); },
    getAttribute() { return null; },
    setAttribute() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
  };
  return el;
}

function crearBoton(codigoBoton) {
  const btn = {
    _attrs: { "data-firma-detalle": codigoBoton, "data-firma-ver": codigoBoton },
    _flecha: { textContent: "▾" },
    listeners: {},
    addEventListener(tipo, fn) { btn.listeners[tipo] = fn; },
    getAttribute(nombre) { return btn._attrs[nombre] || null; },
    querySelector(sel) { return sel === ".hi-flecha" ? btn._flecha : null; },
    click() { if (btn.listeners.click) btn.listeners.click(); },
  };
  return btn;
}

function crearDivDetalle(id) {
  const el = crearElementoGenerico(id);
  el.hidden = true;
  return el;
}

/* Contenedor de Firmas: al asignar innerHTML parsea los botones de
   detalle y de planilla y registra los divs de detalle por id, como
   haría el navegador. */
function crearContenedorFirmas(registro) {
  const cont = {
    _html: "",
    _botonesDetalle: [],
    _botonesVer: [],
    style: {},
    set innerHTML(v) {
      cont._html = String(v);
      cont._botonesDetalle = [];
      cont._botonesVer = [];
      let m;
      const reDet = /data-firma-detalle="([^"]+)"/g;
      while ((m = reDet.exec(cont._html))) cont._botonesDetalle.push(crearBoton(m[1]));
      const reVer = /data-firma-ver="([^"]+)"/g;
      while ((m = reVer.exec(cont._html))) cont._botonesVer.push(crearBoton(m[1]));
      const reDiv = /id="(det-firma-[^"]+)"([^>]*)>/g;
      while ((m = reDiv.exec(cont._html))) {
        const id = m[1];
        if (!registro[id]) registro[id] = crearDivDetalle(id);
        registro[id].hidden = /\bhidden\b/.test(m[2]);
      }
    },
    get innerHTML() { return cont._html; },
    querySelectorAll(sel) {
      if (sel === "[data-firma-detalle]") return cont._botonesDetalle;
      if (sel === "[data-firma-ver]") return cont._botonesVer;
      return [];
    },
  };
  return cont;
}

function correrSlice(ctx, inicio, fin) {
  const a = html.indexOf(inicio);
  const b = html.indexOf(fin, a);
  assert.ok(a !== -1 && b > a, "no se encontró el slice: " + inicio);
  vm.runInContext(html.slice(a, b), ctx, { filename: "slice.js" });
}

function prepararFirmas(datos, opciones) {
  const opts = opciones || {};
  const registro = {};
  const llamadasFetch = [];
  let fotosFetch = opts.fotos || [];
  const guardados = { firmasEventos: 0 };
  const ctx = {
    console,
    document: {
      getElementById(id) {
        if (id === "firmasLista") {
          if (!registro.firmasLista) registro.firmasLista = crearContenedorFirmas(registro);
          return registro.firmasLista;
        }
        if (!registro[id]) registro[id] = crearElementoGenerico(id);
        return registro[id];
      },
    },
    fetch: async (url) => {
      llamadasFetch.push(url);
      return { ok: true, json: async () => ({ fotos: fotosFetch }) };
    },
    codigosData: datos.codigos || {},
    firmasData: datos.firmas || {},
    firmasEventosData: datos.firmasEventos || {},
    compData: datos.compData || { items: [] },
    histData: datos.histData || { clientes: {} },
    codigosSave() {},
    firmasSave() {},
    compSave() {},
    histSave() {},
    firmasEventosSave() { guardados.firmasEventos++; },
    PERFILES: { malo: { nombre: "Malo" }, regular: { nombre: "Regular" }, bueno: { nombre: "Bueno" } },
    pbPerfilPlanilla() { return { nombre: "Regular" }; },
    /* Filas mensuales simples desde la primera fecha del plan: alcanza
       para probar el resumen Hoy y el detalle del cliente. */
    pbFilasPlanilla(d) {
      const filas = [];
      const base = new Date((d.f || hoyISOReal()) + "T00:00:00Z");
      for (let i = 1; i <= d.p; i++) {
        const dt = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + (i - 1), base.getUTCDate()));
        filas.push({ n: i, venc: dt.toISOString().slice(0, 10), cuota: 100, restante: 0, saldo: d.m, capital: 50, interes: 30, cargos: 20 });
      }
      return { filas, totQ: 100 * d.p };
    },
    etapaCreditoDe() { return { etapa: "primera", tope: 700, primerPrestamo: "", pct: null }; },
    fotosSolHTML(fotos) { return fotos.map((f) => '<img src="' + f.url + '">').join(""); },
  };
  vm.createContext(ctx);
  correrSlice(ctx, "  function fmt(n){", "  function fmtPct(x){");
  correrSlice(ctx, "  function fechaBonita(iso){", "  function sumarMeses(iso, n){");
  correrSlice(ctx, "  function esc(s){", "  function statsDe(cli){");
  correrSlice(ctx, "  function pbEventoFirmaValido(ev){", "  /* Saldo restante de un préstamo aprobado");
  correrSlice(ctx, "  function completarEventosFirmaDesdeFirmas(){", "  completarEventosFirmaDesdeFirmas();\n  renderFirmasEventos();");
  correrSlice(ctx, "  function statsDe(cli){", "  function renderHistorial(){");
  return {
    ctx, registro, llamadasFetch, guardados,
    ponerFotos(f) { fotosFetch = f; },
  };
}

/* ===== Firmas: estático ===== */

test("Firmas: la sección dice que el nombre se puede tocar y las funciones existen", () => {
  assert.ok(html.includes("Tocá el nombre de un cliente para ver todo su historial y las fotos de su solicitud."), "falta la indicación de que la firma es clicable");
  assert.ok(html.includes("function completarEventosFirmaDesdeFirmas"), "falta completarEventosFirmaDesdeFirmas");
  assert.ok(html.includes("function clienteDeFirma"), "falta clienteDeFirma");
  assert.ok(html.includes('data-firma-detalle="'), "falta el botón de detalle en cada firma");
  assert.ok(html.includes("function resumenHoy"), "falta resumenHoy");
  assert.ok(html.includes("function renderResumenHoy"), "falta renderResumenHoy");
});

test("Marcar firmado refresca la sección Firmas", () => {
  const i = html.indexOf('if (partes[0] === "firmar") renderFirmasEventos();');
  assert.ok(i !== -1, "el handler de Marcar firmado tiene que refrescar Firmas");
  const j = html.lastIndexOf("renderCodigos();", i);
  assert.ok(j !== -1 && j < i, "primero se refrescan los códigos y después Firmas");
});

/* ===== Firmas: completar eventos desde los firmados ===== */

test("Firmas muestra códigos firmados sin evento, con la fecha del código", () => {
  const { ctx, guardados } = prepararFirmas({
    codigos: {
      "PB1-001": codigo("Katherine", "000", 500, 3, "malo", "anulado"),
      "PB1-002": codigo("Rosa María", "222", 2500, 6, "regular", "firmado", "2026-12-08"),
      "PB1-003": codigo("Kevin", "333", 700, 3, "malo", "firmado", "2026-12-08"),
      "PB1-004": codigo("Juan", "444", 1000, 6, "regular", "emitido"),
    },
    firmas: {},
    firmasEventos: {},
  });
  vm.runInContext("completarEventosFirmaDesdeFirmas();", ctx);
  assert.deepEqual(Object.keys(ctx.firmasEventosData).sort(), ["PB1-002", "PB1-003"], "solo los firmados derivan evento");
  assert.equal(ctx.firmasEventosData["PB1-002"].fecha, "2026-12-08", "la fecha sale del campo firmado del código");
  assert.equal(ctx.firmasEventosData["PB1-002"].hora, "", "sin hora registrada, queda vacía");
  assert.equal(ctx.firmasEventosData["PB1-003"].nombre, "Kevin");
  assert.ok(guardados.firmasEventos >= 1, "los eventos derivados se tienen que guardar");
});

test("la fecha de firma también puede venir del registro de firmas", () => {
  const { ctx } = prepararFirmas({
    codigos: {
      "PB1-006": codigo("Sin Fecha En Código", "666", 500, 3, "malo", "firmado", ""),
    },
    firmas: { "PB1-006": "2026-12-07" },
    firmasEventos: {},
  });
  vm.runInContext("completarEventosFirmaDesdeFirmas();", ctx);
  assert.equal(ctx.firmasEventosData["PB1-006"] && ctx.firmasEventosData["PB1-006"].fecha, "2026-12-07", "la fecha del registro de firmas también vale");
});

test("no se sobrescribe un evento existente ni se crea sin fecha válida", () => {
  const { ctx } = prepararFirmas({
    codigos: {
      "PB1-002": codigo("Rosa María", "222", 2500, 6, "regular", "firmado", "2026-12-08"),
      "PB1-005": codigo("Sin Fecha", "555", 500, 3, "malo", "firmado", ""),
    },
    firmas: {},
    firmasEventos: { "PB1-002": { nombre: "Rosa María", fecha: "2026-12-01", hora: "10:30" } },
  });
  vm.runInContext("completarEventosFirmaDesdeFirmas();", ctx);
  assert.equal(ctx.firmasEventosData["PB1-002"].fecha, "2026-12-01", "el evento existente no se toca");
  assert.equal(ctx.firmasEventosData["PB1-002"].hora, "10:30", "la hora existente no se toca");
  assert.ok(!ctx.firmasEventosData["PB1-005"], "sin fecha válida no se crea evento");
});

/* ===== Firmas: render y clic ===== */

function datosFirmasRender() {
  return {
    codigos: {
      "PB1-002": codigo("Rosa María", "222", 2500, 6, "regular", "firmado", "2026-12-08"),
      "PB1-003": codigo("Kevin", "333", 700, 3, "malo", "firmado", "2026-12-08", { solId: "SOL-SB7U9F" }),
    },
    firmas: {},
    firmasEventos: {},
    histData: { clientes: { 222: cliente("Rosa María", "222", { m: 2500, p: 6, nv: "regular", f: "2026-12-05" }, []) } },
  };
}

test("render de Firmas: muestra los firmados sin evento, con historial y fotos", () => {
  const { ctx, registro } = prepararFirmas(datosFirmasRender());
  vm.runInContext("renderFirmasEventos();", ctx);
  const lista = registro.firmasLista;
  assert.ok(lista.innerHTML.includes("Rosa María"), "falta Rosa María en Firmas");
  assert.ok(lista.innerHTML.includes("Kevin"), "falta Kevin en Firmas");
  assert.ok(lista.innerHTML.includes("08/12/2026"), "falta la fecha de la firma");
  assert.ok(lista.innerHTML.includes("Su crédito"), "el detalle tiene que mostrar Su crédito");
  assert.ok(lista.innerHTML.includes("Sin pagos registrados todavía"), "Rosa María no tiene pagos todavía");
  assert.ok(lista.innerHTML.includes('data-fotos-sol="SOL-SB7U9F"'), "el detalle de Kevin tiene que traer el contenedor de fotos de su solicitud");
  assert.ok(lista.innerHTML.includes('data-firma-detalle="PB1-002"'), "el nombre de Rosa María tiene que ser clicable");
  assert.ok(lista.innerHTML.includes('data-firma-detalle="PB1-003"'), "el nombre de Kevin tiene que ser clicable");
  assert.ok(lista.innerHTML.includes("Ver planilla firmada"), "falta el botón de ver planilla firmada");
  assert.equal(registro.firmasVacio.style.display, "none", "con firmas, el mensaje de vacío se esconde");
});

test("clic en una firma abre su historial y lo cierra", () => {
  const { ctx, registro } = prepararFirmas(datosFirmasRender());
  vm.runInContext("renderFirmasEventos();", ctx);
  const lista = registro.firmasLista;
  const btn = lista.querySelectorAll("[data-firma-detalle]").find((b) => b.getAttribute("data-firma-detalle") === "PB1-002");
  assert.ok(btn, "falta el botón de detalle de PB1-002");
  const det = registro["det-firma-PB1-002"];
  assert.ok(det, "falta el div de detalle de PB1-002");
  assert.equal(det.hidden, true, "el detalle empieza cerrado");
  btn.click();
  assert.equal(det.hidden, false, "al tocar el nombre se abre el historial");
  assert.equal(btn.querySelector(".hi-flecha").textContent, "▴", "la flecha tiene que apuntar arriba al abrir");
  btn.click();
  assert.equal(det.hidden, true, "al tocar de nuevo se cierra");
  assert.equal(btn.querySelector(".hi-flecha").textContent, "▾", "la flecha vuelve a apuntar abajo");
});

test("cargarFotosDe trae las fotos de la solicitud", async () => {
  const { ctx, llamadasFetch, ponerFotos } = prepararFirmas({ codigos: {}, firmas: {}, firmasEventos: {} });
  ponerFotos([{ url: "https://ejemplo.test/foto1.jpg" }, { url: "https://ejemplo.test/foto2.jpg" }]);
  const contFotos = {
    _attrs: { "data-fotos-sol": "SOL-SB7U9F" },
    innerHTML: "",
    getAttribute(n) { return contFotos._attrs[n] || null; },
    setAttribute(n, v) { contFotos._attrs[n] = v; },
  };
  const det = { querySelectorAll(sel) { return sel === "[data-fotos-sol]" ? [contFotos] : []; } };
  ctx.detPrueba = det;
  vm.runInContext("cargarFotosDe(detPrueba);", ctx);
  await esperar();
  assert.ok(llamadasFetch.includes("/api/fotos/SOL-SB7U9F"), "tiene que pedir las fotos de la solicitud: " + llamadasFetch.join(", "));
  assert.ok(contFotos.innerHTML.includes("foto1.jpg"), "las fotos tienen que quedar en el detalle");
  assert.ok(contFotos.innerHTML.includes("foto2.jpg"), "todas las fotos tienen que quedar en el detalle");
  vm.runInContext("cargarFotosDe(detPrueba);", ctx);
  await esperar();
  assert.equal(llamadasFetch.length, 1, "las fotos se cargan una sola vez por apertura");
});

/* ===== Resumen "Hoy" ===== */

test("resumen Hoy: paga hoy, atrasado, falta firmar y comprobante por revisar", () => {
  const hoy = hoyISOReal();
  const ayer = isoMasDias(hoy, -1);
  const { ctx, registro } = prepararFirmas({
    codigos: {
      "PB1-004": codigo("Juan Perez", "444", 1000, 6, "regular", "emitido"),
    },
    firmas: {},
    firmasEventos: {},
    compData: { items: [{ nombre: "Ana", cuota: 1, monto: 500, estado: "pendiente" }] },
    histData: {
      clientes: {
        111: cliente("Ana", "111", { m: 700, p: 3, nv: "malo", f: hoy }, []),
        222: cliente("María Elena", "222", { m: 1800, p: 6, nv: "regular", f: ayer }, []),
        333: cliente("Carlos", "333", { m: 500, p: 3, nv: "malo", f: hoy }, [pago("p-c1", 1, 100, hoy, hoy)]),
      },
    },
  });
  vm.runInContext("renderResumenHoy();", ctx);
  const texto = registro.resumenHoy.innerHTML;
  assert.ok(texto.includes("Pagan hoy:"), "falta la línea de quién paga hoy: " + texto);
  assert.ok(texto.includes("Ana"), "Ana paga hoy");
  assert.ok(!texto.includes("Carlos"), "Carlos ya pagó su cuota de hoy, no tiene que salir");
  assert.ok(texto.includes("Atrasados:"), "falta la línea de atrasados: " + texto);
  assert.ok(texto.includes("María Elena"), "María Elena está atrasada");
  assert.ok(texto.includes("hace 1 día"), "tiene que decir hace cuánto venció: " + texto);
  assert.ok(texto.includes("Faltan firmar:"), "falta la línea de códigos sin firmar: " + texto);
  assert.ok(texto.includes("PB1-004"), "falta el código sin firmar");
  assert.ok(texto.includes("Juan Perez"), "falta el nombre del código sin firmar");
  assert.match(texto, /Sin firmar — hace \d+ días/, "tiene que decir hace cuánto espera la firma: " + texto);
  assert.ok(texto.includes("Comprobantes por revisar:"), "falta la línea de comprobantes: " + texto);
  assert.ok(texto.includes("cuota Nº 1"), "falta la cuota del comprobante");
  assert.ok(!texto.includes("No hay nada pendiente hoy"), "hay pendientes, no tiene que decir que no hay nada");
});

test("resumen Hoy: sin nada pendiente dice que no hay nada pendiente hoy", () => {
  const { ctx, registro } = prepararFirmas({
    codigos: {}, firmas: {}, firmasEventos: {},
    histData: { clientes: {} },
    compData: { items: [] },
  });
  vm.runInContext("renderResumenHoy();", ctx);
  assert.ok(registro.resumenHoy.innerHTML.includes("No hay nada pendiente hoy."), "sin pendientes tiene que decirlo: " + registro.resumenHoy.innerHTML);
});

test("resumen Hoy: historial vacío no se rompe y el código firmado sin historial también cuenta", () => {
  const hoy = hoyISOReal();
  const { ctx, registro } = prepararFirmas({
    codigos: {
      "PB1-003": codigo("Kevin", "333", 700, 3, "malo", "firmado", hoy, { f: hoy }),
    },
    firmas: {},
    firmasEventos: {},
    histData: { clientes: {} },
    compData: { items: [] },
  });
  vm.runInContext("renderResumenHoy();", ctx);
  const texto = registro.resumenHoy.innerHTML;
  assert.ok(texto.includes("Pagan hoy:"), "falta la línea de quién paga hoy: " + texto);
  assert.ok(texto.includes("Kevin"), "Kevin paga hoy aunque no tenga historial");
});

test("resumen Hoy: se actualiza al entrar como dueño y al sincronizar", () => {
  const i = html.indexOf("function activarModoDueno(){");
  assert.ok(i !== -1, "falta activarModoDueno");
  const j = html.indexOf("renderResumenHoy();", i);
  const finDueno = html.indexOf("function desactivarModoDueno", i);
  assert.ok(j !== -1 && j < finDueno, "al entrar como dueño se tiene que actualizar el resumen Hoy");
  const k = html.indexOf("function pbAplicarEstado(res){");
  assert.ok(k !== -1, "falta pbAplicarEstado");
  const l = html.indexOf("renderResumenHoy();", k);
  assert.ok(l !== -1, "al aplicar lo del servidor se tiene que actualizar el resumen Hoy");
  assert.ok(html.includes('<section id="resumen-hoy" class="owner-only">'), "el resumen Hoy tiene que ser solo dueño");
});
