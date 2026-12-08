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

/* ===== Caso Kevin: fotos y depósito en el detalle (punto 3) ==========
   Datos reales confirmados por Yamal, 2026-12-08: Kevin Alejandro Vaca
   Balcazar, solicitud SOL-SB7U9F, código PB1-003. Fotos que adjuntó:
   carnet anverso, carnet reverso, foto actual y QR para el depósito.
   Depósito: BCP cuenta 20151654568312, titular Kevin Alejandro Vaca
   Balcazar. El dueño vio las fotos en Aprobación al aprobar, pero
   después de aprobar y lanzar el código ya no las veía en ningún lado:
   el detalle tiene que mostrar las fotos y los datos del depósito. */

function codigoKevin(extra) {
  return codigo(
    "Kevin Alejandro Vaca Balcazar", "11398002", 700, 3, "malo",
    "firmado", "2026-12-08",
    Object.assign(
      { f: "2027-01-08", g: "Yamal Nallar", db: "Bcp", dc: "20151654568312", dt: "Kevin alejandro vaca balcazar", dq: 1, solId: "SOL-SB7U9F", sol: 700, emitido: "2026-12-08" },
      extra || {}
    )
  );
}

function fotosKevin() {
  return [
    { rol: "carnet-frente", url: "/api/foto/SOL-SB7U9F/carnet-frente" },
    { rol: "carnet-reverso", url: "/api/foto/SOL-SB7U9F/carnet-reverso" },
    { rol: "foto-actual", url: "/api/foto/SOL-SB7U9F/foto-actual" },
    { rol: "qr-deposito", url: "/api/foto/SOL-SB7U9F/qr-deposito" },
  ];
}

test("Kevin (PB1-003): el detalle muestra las fotos de su solicitud y los datos del depósito", () => {
  const { ctx, registro } = prepararFirmas({
    codigos: { "PB1-003": codigoKevin() },
  });
  vm.runInContext("renderFirmasEventos();", ctx);
  const html = registro.firmasLista.innerHTML;
  assert.ok(html.includes('data-fotos-sol="SOL-SB7U9F"'), "el detalle no trae el contenedor de fotos de SOL-SB7U9F");
  assert.ok(html.includes("Depósito del préstamo"), "falta el bloque de depósito");
  assert.ok(html.includes("Bcp"), "falta el banco del depósito");
  assert.ok(html.includes("20151654568312"), "falta la cuenta del depósito");
  assert.ok(html.includes("Kevin alejandro vaca balcazar"), "falta el titular del depósito");
  assert.ok(html.includes("QR de depósito"), "falta el QR de depósito");
  assert.ok(html.includes("Vincular o cambiar el código de fotos"), "falta el control para vincular fotos");
});

test("Kevin: al abrir el detalle se cargan sus 4 fotos (carnet, foto actual y QR)", async () => {
  const { ctx, ponerFotos, llamadasFetch } = prepararFirmas({
    codigos: { "PB1-003": codigoKevin() },
  });
  ponerFotos(fotosKevin());
  const cont = crearContenedorFotos("SOL-SB7U9F");
  const det = crearDivDetalle("det-firma-PB1-003");
  det.querySelectorAll = (sel) => sel === "[data-fotos-sol]" ? [cont] : [];
  ctx.det = det;
  vm.runInContext("cargarFotosDe(det);", ctx);
  await esperar();
  assert.ok(llamadasFetch.includes("/api/fotos/SOL-SB7U9F"), "no se pidieron las fotos de SOL-SB7U9F al servidor");
  for (const f of fotosKevin()) {
    assert.ok(cont.innerHTML.includes(f.url), "la foto " + f.rol + " no apareció en el detalle");
  }
});

test("fotosSolHTML: cada foto lleva su rótulo (carnet, foto actual, QR de depósito, garante)", () => {
  const ctx = { console };
  vm.createContext(ctx);
  correrSlice(ctx, "  function esc(s){", "  function statsDe(cli){");
  correrSlice(ctx, "  var ETIQUETAS_ROL = {", "  /* Mostrar las fotos de una solicitud");
  const html = vm.runInContext(`fotosSolHTML([
    { rol: "carnet-frente", url: "u1" },
    { rol: "carnet-reverso", url: "u2" },
    { rol: "foto-actual", url: "u3" },
    { rol: "qr-deposito", url: "u4" },
    { rol: "garante-carnet-frente", url: "u5" },
    { rol: "garante-carnet-reverso", url: "u6" },
    { rol: "garante-foto", url: "u7" },
  ]);`, ctx);
  assert.ok(html.includes("Carnet — frente"), "falta el rótulo del carnet anverso");
  assert.ok(html.includes("Carnet — atrás"), "falta el rótulo del carnet reverso");
  assert.ok(html.includes("Foto actual"), "falta el rótulo de la foto actual");
  assert.ok(html.includes("QR de depósito"), "falta el rótulo del QR de depósito");
  assert.ok(html.includes("Garante — carnet frente"), "falta el rótulo del carnet del garante");
  assert.ok(html.includes("Garante — carnet atrás"), "falta el rótulo del reverso del carnet del garante");
  assert.ok(html.includes("Garante — foto"), "falta el rótulo de la foto del garante");
  assert.ok(html.includes('alt="Foto de la solicitud: qr-deposito"'), "falta el atributo de rol del QR");
  // Tocar una foto la abre grande en una pestaña nueva.
  assert.ok(html.includes('target="_blank"'), "el clic para ver grande no está cableado");
  assert.ok(html.includes('href="u4"'), "falta el enlace de la foto del QR");
});

/* ---- Historial: icono redondo, lista completa y vincular fotos ---- */

function crearBotonDetalleHist(carnet) {
  const b = {
    _attrs: { "data-detalle": carnet },
    _flecha: { textContent: "▾" },
    listeners: {},
    addEventListener(tipo, fn) { b.listeners[tipo] = fn; },
    getAttribute(nombre) { return b._attrs[nombre] || null; },
    querySelector(sel) { return sel === ".hi-flecha" ? b._flecha : null; },
    click() { if (b.listeners.click) b.listeners.click(); },
  };
  return b;
}

function crearAvatarFake(solId, texto) {
  const sp = {
    _attrs: { "data-avatar-sol": solId },
    _html: texto,
    classList: { remove() { /* quita el círculo de iniciales al poner la foto */ } },
    getAttribute(n) { return sp._attrs[n] || null; },
    setAttribute(n, v) { sp._attrs[n] = v; },
    get innerHTML() { return sp._html; },
    set innerHTML(v) { sp._html = String(v); },
  };
  return sp;
}

function crearContenedorFotos(solId) {
  const cont = {
    _attrs: { "data-fotos-sol": solId },
    _html: "",
    getAttribute(n) { return cont._attrs[n] || null; },
    setAttribute(n, v) { cont._attrs[n] = v; },
    get innerHTML() { return cont._html; },
    set innerHTML(v) { cont._html = String(v); },
  };
  return cont;
}

/* Contenedor de Historial: al asignar innerHTML parsea los botones de
   detalle, los divs de detalle y los iconos redondos (avatar) de cada
   cliente, como haría el navegador. */
function crearContenedorHistorial(registro) {
  const cont = {
    _html: "",
    _botonesDetalle: [],
    _avatares: [],
    style: {},
    set innerHTML(v) {
      cont._html = String(v);
      cont._botonesDetalle = [];
      cont._avatares = [];
      let m;
      const reDet = /data-detalle="([^"]+)"/g;
      while ((m = reDet.exec(cont._html))) cont._botonesDetalle.push(crearBotonDetalleHist(m[1]));
      const reDiv = /id="(det-[^"]+)"([^>]*)>/g;
      while ((m = reDiv.exec(cont._html))) {
        const id = m[1];
        if (!registro[id]) registro[id] = crearDivDetalle(id);
        registro[id].hidden = /\bhidden\b/.test(m[2]);
      }
      const reAv = /<span class="cli-avatar[^>]*>([\s\S]*?)<\/span>/g;
      while ((m = reAv.exec(cont._html))) {
        const sol = /data-avatar-sol="([^"]+)"/.exec(m[0]);
        if (sol) cont._avatares.push(crearAvatarFake(sol[1], m[1]));
      }
    },
    get innerHTML() { return cont._html; },
    querySelectorAll(sel) {
      if (sel === "[data-detalle]") return cont._botonesDetalle;
      if (sel === "[data-borrar]") return [];
      if (sel === "[data-vincular-sol]") return [];
      return [];
    },
  };
  return cont;
}

function prepararHistorial(datos) {
  const registro = {};
  const llamadasFetch = [];
  let fotosPorSol = datos.fotosSol || {};
  const ctx = {
    console,
    document: {
      getElementById(id) {
        if (id === "histClientes") {
          if (!registro.histClientes) registro.histClientes = crearContenedorHistorial(registro);
          return registro.histClientes;
        }
        if (registro[id]) return registro[id];
        registro[id] = crearElementoGenerico(id);
        return registro[id];
      },
      querySelectorAll(sel) {
        const m = /^\[data-avatar-sol="([^"]+)"\]$/.exec(sel);
        if (m) return (registro.histClientes ? registro.histClientes._avatares : []).filter((a) => a.getAttribute("data-avatar-sol") === m[1]);
        if (sel === "[data-avatar-sol]") return registro.histClientes ? registro.histClientes._avatares : [];
        return [];
      },
    },
    fetch: async (url) => {
      llamadasFetch.push(url);
      const m = /^\/api\/fotos\/(SOL-[A-Za-z0-9]+)$/.exec(url);
      if (m) return { ok: true, json: async () => ({ fotos: fotosPorSol[m[1]] || [] }) };
      return { ok: true, json: async () => ({ fotos: [] }) };
    },
    localStorage: {
      getItem() { return null; },
      setItem() {},
      removeItem() {},
    },
    window: {},
    setTimeout(fn) { return 0; },
    setInterval(fn) { return 0; },
    codigosData: datos.codigos || {},
    firmasData: {},
    firmasEventosData: {},
    compData: { items: [] },
    histData: datos.histData || { clientes: {} },
    /* CAMPOS_SUBIR_DUENO vive en la página antes del primer render (orden
       de carga, 2026-12-08): el slice de detalleCliente no lo trae, así
       que se pone acá con los mismos 4 campos de la página. */
    CAMPOS_SUBIR_DUENO: [
      { clave: "ciAnverso", rol: "carnet-frente", etiqueta: "Carnet — frente" },
      { clave: "ciReverso", rol: "carnet-reverso", etiqueta: "Carnet — atrás" },
      { clave: "fotoSolicitante", rol: "foto-actual", etiqueta: "Foto actual" },
      { clave: "depQr", rol: "qr-deposito", etiqueta: "QR de depósito" },
    ],
    codigosSave() {},
    firmasSave() {},
    firmasEventosSave() {},
    compSave() {},
    histSave() {},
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
    fotosSolHTML(fotos) {
      return fotos.map((f) => '<img src="' + f.url + '">').join("");
    },
  };
  vm.createContext(ctx);
  correrSlice(ctx, "  function fmt(n){", "  function fmtPct(x){");
  correrSlice(ctx, "  function fechaBonita(iso){", "  function sumarMeses(iso, n){");
  correrSlice(ctx, "  function esc(s){", "  function statsDe(cli){");
  correrSlice(ctx, "  function statsDe(cli){", "  function renderHistorial(){");
  correrSlice(ctx, "  function renderHistorial(){", "  if (histForm){");
  vm.runInContext("renderHistorial();", ctx);
  return {
    ctx,
    registro,
    llamadasFetch,
    ponerFotosSol(mapa) { fotosPorSol = mapa; },
  };
}

test("Historial: la lista incluye a los firmados sin pagos (Kevin, Rosa María)", () => {
  const { registro } = prepararHistorial({
    codigos: {
      "PB1-003": codigoKevin(),
      "PB1-002": codigo("Rosa María Nallar Salvatierra", "222", 2500, 3, "regular", "firmado", "2026-12-08"),
    },
    histData: { clientes: {} },
  });
  const html = registro.histClientes.innerHTML;
  assert.ok(html.includes("Kevin Alejandro Vaca Balcazar"), "Kevin no aparece en el Historial");
  assert.ok(html.includes("Rosa María Nallar Salvatierra"), "Rosa María no aparece en el Historial");
  assert.ok(html.includes("Sin pagos registrados todavía"), "falta el aviso de sin pagos");
  assert.ok(html.includes('data-avatar-sol="SOL-SB7U9F"'), "el avatar de Kevin no quedó ligado a SOL-SB7U9F");
  assert.ok(html.includes(">KA<"), "el círculo de Kevin tiene que llevar sus iniciales KA");
  assert.ok(html.includes(">RM<"), "el círculo de Rosa María tiene que llevar sus iniciales RM");
  assert.ok(html.includes("Sin fotos"), "Rosa María, sin solicitud ligada, tiene que decir Sin fotos");
  assert.ok(registro.histPagos.innerHTML.includes("Sin pagos registrados por ahora."), "falta el aviso de sin pagos en la lista de pagos");
});

test("Historial: el icono redondo muestra la foto actual cuando ya está en caché", () => {
  const { ctx, registro } = prepararHistorial({
    codigos: { "PB1-003": codigoKevin() },
    histData: { clientes: {} },
    fotosSol: { "SOL-SB7U9F": fotosKevin() },
  });
  ctx.fotosSolCache["SOL-SB7U9F"] = [{ rol: "foto-actual", url: "/api/foto/SOL-SB7U9F/foto-actual" }];
  vm.runInContext("renderHistorial();", ctx);
  const html = registro.histClientes.innerHTML;
  assert.ok(html.includes('<img src="/api/foto/SOL-SB7U9F/foto-actual"'), "el avatar no muestra la foto actual de Kevin");
  assert.ok(!html.includes(">KA<"), "quedaron las iniciales en vez de la foto");
});

test("Historial: cargarAvatares pide la foto al servidor y cambia el círculo por la foto", async () => {
  const { registro, llamadasFetch } = prepararHistorial({
    codigos: { "PB1-003": codigoKevin() },
    histData: { clientes: {} },
    fotosSol: { "SOL-SB7U9F": fotosKevin() },
  });
  // Al renderizar, el avatar era el círculo de iniciales (sin caché).
  const avatar = registro.histClientes._avatares.find((a) => a.getAttribute("data-avatar-sol") === "SOL-SB7U9F");
  assert.ok(avatar, "falta el avatar de Kevin");
  assert.equal(avatar.innerHTML, "KA");
  // El render ya disparó cargarAvatares; esperamos la respuesta del servidor.
  await esperar();
  assert.ok(llamadasFetch.includes("/api/fotos/SOL-SB7U9F"), "no se pidieron las fotos de SOL-SB7U9F");
  assert.ok(avatar.innerHTML.includes('<img src="/api/foto/SOL-SB7U9F/foto-actual"'), "el círculo no se cambió por la foto actual");
});

test("Historial: tocar el icono del cliente abre su detalle y carga sus fotos", async () => {
  const { registro, llamadasFetch } = prepararHistorial({
    codigos: { "PB1-003": codigoKevin() },
    histData: { clientes: {} },
    fotosSol: { "SOL-SB7U9F": fotosKevin() },
  });
  const boton = registro.histClientes._botonesDetalle.find((b) => b.getAttribute("data-detalle") === "11398002");
  assert.ok(boton, "falta el botón del cliente");
  const det = registro["det-11398002"];
  assert.ok(det, "falta el div de detalle");
  assert.equal(det.hidden, true, "el detalle tenía que empezar cerrado");
  const contFotos = crearContenedorFotos("SOL-SB7U9F");
  det.querySelectorAll = (sel) => sel === "[data-fotos-sol]" ? [contFotos] : [];
  boton.click();
  assert.equal(det.hidden, false, "tocar el icono no abrió el detalle");
  assert.equal(boton.querySelector(".hi-flecha").textContent, "▴");
  await esperar();
  assert.ok(llamadasFetch.includes("/api/fotos/SOL-SB7U9F"), "al abrir el detalle no se pidieron las fotos");
  for (const f of fotosKevin()) {
    assert.ok(contFotos.innerHTML.includes(f.url), "la foto " + f.rol + " no apareció al abrir el detalle");
  }
});

test("Historial vacío no se rompe y el cliente sin fotos dice Sin fotos", () => {
  const { registro } = prepararHistorial({
    codigos: { "PB1-002": codigo("Rosa María Nallar Salvatierra", "222", 2500, 3, "regular", "firmado", "2026-12-08") },
    histData: { clientes: {} },
  });
  const html = registro.histClientes.innerHTML;
  assert.ok(html.includes("Rosa María Nallar Salvatierra"));
  assert.ok(html.includes("Sin fotos"), "el cliente sin solicitud tiene que decir Sin fotos");
  assert.ok(html.includes("Vincular o cambiar el código de fotos"), "falta el control para vincular las fotos");
  // Y con cero clientes tampoco se rompe.
  const vacio = prepararHistorial({ codigos: {}, histData: { clientes: {} } });
  assert.ok(vacio.registro.histClientes.innerHTML.includes("Todavía no hay clientes"));
  assert.ok(vacio.registro.histPagos.innerHTML.includes("Sin pagos registrados por ahora."));
});

test("clientesConocidos une historial y códigos sin duplicar a nadie", () => {
  const { ctx } = prepararHistorial({
    codigos: {
      "PB1-003": codigoKevin(),
      "PB1-001": codigo("Ana", "111", 1000, 6, "regular"),
    },
    histData: { clientes: { 111: cliente("Ana", "111", null, [pago("p-a1", 1, 500, "2026-12-05", "2026-12-05")]) } },
  });
  const lista = vm.runInContext("clientesConocidos();", ctx);
  assert.equal(lista.length, 2, "tiene que haber 2 clientes conocidos");
  const ana = lista.find((c) => c.carnet === "111");
  assert.ok(ana, "falta Ana");
  assert.equal(ana.cli.pagos.length, 1, "Ana perdió sus pagos al unir");
  const kevin = lista.find((c) => c.carnet === "11398002");
  assert.ok(kevin, "falta Kevin");
  assert.equal(kevin.codigo, "PB1-003");
  assert.equal(kevin.solId, "SOL-SB7U9F");
});

test("vincularFotosCliente liga el SOL al código y el detalle muestra las fotos", () => {
  const { ctx, registro } = prepararFirmas({
    codigos: { "PB1-003": codigoKevin({ solId: "" }) },
  });
  vm.runInContext("renderFirmasEventos();", ctx);
  const lista = registro.firmasLista;
  assert.ok(!lista.innerHTML.includes('data-fotos-sol="SOL-SB7U9F"'), "antes de vincular no tenía que haber fotos");
  assert.ok(lista.innerHTML.includes("Sin fotos"), "antes de vincular tenía que decir Sin fotos");
  const err = vm.runInContext('vincularFotosCliente("11398002", "SOL-SB7U9F");', ctx);
  assert.equal(err, "", "vincularFotosCliente devolvió un error: " + err);
  assert.equal(ctx.codigosData["PB1-003"].solId, "SOL-SB7U9F");
  assert.ok(lista.innerHTML.includes('data-fotos-sol="SOL-SB7U9F"'), "después de vincular, el detalle no muestra las fotos");
  assert.ok(!lista.innerHTML.includes("Sin fotos"), "después de vincular ya no tenía que decir Sin fotos");
});

test("vincularFotosCliente rechaza un código SOL inválido y un cliente sin código", () => {
  const { ctx } = prepararFirmas({
    codigos: { "PB1-003": codigoKevin({ solId: "" }) },
  });
  const errFormato = vm.runInContext('vincularFotosCliente("11398002", "XXX");', ctx);
  assert.ok(errFormato, "tenía que rechazar un SOL con formato inválido");
  assert.equal(ctx.codigosData["PB1-003"].solId, "", "el formato inválido cambió el solId");
  const errSinCodigo = vm.runInContext('vincularFotosCliente("99999999", "SOL-SB7U9F");', ctx);
  assert.ok(errSinCodigo, "tenía que avisar que el cliente no tiene código");
});

/* ===== El solId viaja en el enlace de aprobación =====================
   Decisión de Yamal, 2026-12-08: el código que llega por enlace a otro
   aparato tiene que quedar ligado a su solicitud, para que las fotos se
   vean también ahí. Los enlaces viejos (sin solId) siguen valiendo. */

test("el solId viaja en el enlace de aprobación y queda guardado al importar el código", () => {
  const ctx = {
    console,
    document: { getElementById: () => null },
    window: {},
    PERFILES: { malo: { nombre: "Malo" }, regular: { nombre: "Regular" }, bueno: { nombre: "Bueno" } },
    codigosData: {},
    codigosSave() {},
    renderCodigos() {},
    hoyISO() { return "2026-12-08"; },
    btoa: (s) => Buffer.from(s, "binary").toString("base64"),
    atob: (s) => Buffer.from(s, "base64").toString("binary"),
  };
  vm.createContext(ctx);
  correrSlice(ctx, "  function hashStr(s){", "  /* La validación de la aprobación vive en el bloque de reglas");
  correrSlice(ctx, "  function importarCodigoEnlace(corto, datos){", "  var apLinkInput");
  ctx.datosEnlace = { n: "Kevin Alejandro Vaca Balcazar", ci: "11398002", m: 700, p: 3, nv: "malo", f: "2027-01-08", g: "Yamal Nallar", solId: "SOL-SB7U9F" };
  const enlace = vm.runInContext("codificarAprobacion(datosEnlace);", ctx);
  assert.ok(enlace.indexOf("PB1-") === 0, "el enlace no empieza con PB1-");
  ctx.enlaceGenerado = enlace;
  const decodificado = vm.runInContext("decodificarAprobacion(enlaceGenerado);", ctx);
  assert.ok(decodificado, "el enlace con solId no verificó");
  assert.equal(decodificado.solId, "SOL-SB7U9F", "el solId no viajó en el enlace");
  // Un enlace viejo (sin solId) sigue verificando y no inventa un solId.
  const enlaceViejo = vm.runInContext(`
    (function(){
      var p = { n: "Kevin Alejandro Vaca Balcazar", ci: "11398002", m: 700, p: 3, nv: "malo", f: "2027-01-08", g: "Yamal Nallar" };
      p.c = hashStr(JSON.stringify(p) + "|PB-BALAS");
      return "PB1-" + btoa(unescape(encodeURIComponent(JSON.stringify(p))));
    })();
  `, ctx);
  ctx.enlaceViejo = enlaceViejo;
  const decViejo = vm.runInContext("decodificarAprobacion(enlaceViejo);", ctx);
  assert.ok(decViejo, "un enlace viejo sin solId ya no verifica");
  assert.ok(!decViejo.solId, "un enlace viejo no tenía que traer solId");
  // El código importado del enlace guarda el solId: las fotos quedan ligadas.
  ctx.decodificado = decodificado;
  vm.runInContext('importarCodigoEnlace("PB1-003", decodificado);', ctx);
  assert.equal(ctx.codigosData["PB1-003"].solId, "SOL-SB7U9F", "al importar el enlace, el código quedó sin solId");
});

/* ===== Caso Rosa María: subir las fotos desde el teléfono del dueño ==
   Datos reales confirmados por Yamal, 2026-12-08: Rosa María Nallar
   Salvatierra, código PB1-002, Bs 2.500 a 6 meses, firmado. Su
   solicitud NO trae código SOL y las 4 fotos dicen "cargada
   (UUID.jpeg) — la adjunto en este chat":
   QR 18d5a954-3ca4-4e55-933f-4f993ac34733.jpeg;
   carnet anverso 52406f0e-1819-446f-9809-d06d65e67b06.jpeg;
   carnet reverso c00be8f3-9e9f-44ec-ac00-06b63d08d615.jpeg;
   foto actual 9D79F6A1-0D98-43DE-9387-15D94296BDBA.jpeg.
   Eso quiere decir que las 4 subidas al servidor fallaron y las fotos
   nunca llegaron: solo están como adjuntos en el chat. Un UUID es el
   nombre original del teléfono, NO una ruta del servidor: no hay SOL
   que encontrar y el control Vincular no puede aceptar UUIDs. El
   dueño sube las fotos acá, desde su teléfono, y quedan en el detalle. */

function codigoRosaMaria(extra) {
  return codigo(
    "Rosa María Nallar Salvatierra", "6350250", 2500, 6, "regular",
    "firmado", "2026-12-08",
    Object.assign(
      { f: "2026-12-05", g: "", db: "Banco de crédito", dc: "20152329454315", dt: "Rosa María Nallar", dq: 1, solId: "", sol: 5000, emitido: "2026-12-08" },
      extra || {}
    )
  );
}

const UUID_ROSA = {
  depQr: "18d5a954-3ca4-4e55-933f-4f993ac34733.jpeg",
  ciAnverso: "52406f0e-1819-446f-9809-d06d65e67b06.jpeg",
  ciReverso: "c00be8f3-9e9f-44ec-ac00-06b63d08d615.jpeg",
  fotoSolicitante: "9D79F6A1-0D98-43DE-9387-15D94296BDBA.jpeg",
};

/* Mock de fetch que graba los POST a /api/foto y responde ok. */
function mockFetchSubida(llamadas) {
  return async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    let cuerpo = null;
    try { cuerpo = opts && opts.body ? JSON.parse(opts.body) : null; } catch (e) { cuerpo = null; }
    llamadas.push({ url, metodo, cuerpo });
    if (metodo === "POST" && url === "/api/foto") {
      return { ok: true, json: async () => ({ ok: true, id: cuerpo.id, rol: cuerpo.rol, url: "/api/foto/" + cuerpo.id + "/" + cuerpo.rol }) };
    }
    return { ok: true, json: async () => ({ fotos: [] }) };
  };
}

test("Rosa María (PB1-002): el detalle trae el bloque para subir las fotos de la solicitud", () => {
  const { ctx, registro } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  vm.runInContext("renderFirmasEventos();", ctx);
  const htmlLista = registro.firmasLista.innerHTML;
  assert.ok(htmlLista.includes("Sin fotos"), "Rosa María sin solId tiene que decir Sin fotos");
  assert.ok(htmlLista.includes("Subir las fotos de la solicitud"), "falta el bloque para subir las fotos");
  assert.ok(htmlLista.includes("la adjunto en este chat"), "falta la explicación de por qué las fotos no llegaron");
  for (const clave of ["ciAnverso", "ciReverso", "fotoSolicitante", "depQr"]) {
    assert.ok(htmlLista.includes('data-subir-foto="' + clave + '"'), "falta el campo para subir " + clave);
  }
  assert.ok(htmlLista.includes('data-subir-carnet="6350250"'), "los campos tienen que llevar el carnet de Rosa María");
  assert.ok(htmlLista.includes("Depósito del préstamo"), "falta el bloque de depósito");
  assert.ok(htmlLista.includes("20152329454315"), "falta la cuenta del depósito de Rosa María");
});

test("Rosa María: subir su foto actual crea un SOL nuevo, lo liga a PB1-002 y lo manda al servidor", async () => {
  const { ctx, registro } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  const llamadas = [];
  ctx.fetch = mockFetchSubida(llamadas);
  vm.runInContext("renderFirmasEventos();", ctx);
  assert.ok(!registro.firmasLista.innerHTML.includes("data-fotos-sol="), "antes de subir no tenía que haber contenedor de fotos");
  const res = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "fotoSolicitante", "data:image/jpeg;base64,AAA", null);', ctx);
  assert.equal(res.ok, true, "la subida devolvió error: " + JSON.stringify(res));
  assert.match(res.solId, /^SOL-[A-Z0-9]{6}$/, "el SOL creado no tiene el formato: " + res.solId);
  assert.equal(res.rol, "foto-actual", "el rol tiene que ser foto-actual");
  assert.equal(ctx.codigosData["PB1-002"].solId, res.solId, "el SOL no quedó ligado a PB1-002");
  const post = llamadas.find((l) => l.metodo === "POST" && l.url === "/api/foto");
  assert.ok(post, "no se hizo el POST a /api/foto");
  assert.equal(post.cuerpo.id, res.solId, "el POST no lleva el SOL creado");
  assert.equal(post.cuerpo.rol, "foto-actual", "el POST no lleva el rol foto-actual");
  assert.equal(post.cuerpo.foto, "data:image/jpeg;base64,AAA", "el POST no lleva la foto");
  assert.ok(registro.firmasLista.innerHTML.includes('data-fotos-sol="' + res.solId + '"'), "después de subir, el detalle no muestra las fotos del SOL nuevo");
  assert.ok(!registro.firmasLista.innerHTML.includes("Sin fotos"), "después de subir ya no tenía que decir Sin fotos");
});

test("Rosa María: sus 4 fotos se suben cada una con su rol y con el mismo SOL", async () => {
  const { ctx } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  const llamadas = [];
  ctx.fetch = mockFetchSubida(llamadas);
  const claves = [["ciAnverso", "carnet-frente"], ["ciReverso", "carnet-reverso"], ["fotoSolicitante", "foto-actual"], ["depQr", "qr-deposito"]];
  let solId = "";
  for (const [clave, rol] of claves) {
    const res = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "' + clave + '", "data:image/jpeg;base64,AAA", null);', ctx);
    assert.equal(res.ok, true, "falló la subida de " + clave + ": " + JSON.stringify(res));
    assert.equal(res.rol, rol, "el rol de " + clave + " tiene que ser " + rol);
    if (!solId) solId = res.solId;
    else assert.equal(res.solId, solId, "cada foto tiene que ir al mismo SOL");
  }
  const posts = llamadas.filter((l) => l.metodo === "POST");
  assert.equal(posts.length, 4, "tienen que ser 4 subidas al servidor");
  assert.equal(ctx.codigosData["PB1-002"].solId, solId, "el SOL de las 4 fotos no quedó ligado a PB1-002");
});

test("Kevin: subir una foto reusa su SOL-SB7U9F, no crea otro", async () => {
  const { ctx } = prepararFirmas({ codigos: { "PB1-003": codigoKevin() } });
  const llamadas = [];
  ctx.fetch = mockFetchSubida(llamadas);
  const res = await vm.runInContext('subirFotoDuenoDataUrl("11398002", "depQr", "data:image/jpeg;base64,AAA", null);', ctx);
  assert.equal(res.ok, true, "la subida devolvió error: " + JSON.stringify(res));
  assert.equal(res.solId, "SOL-SB7U9F", "tenía que reusar el SOL de Kevin");
  assert.equal(ctx.codigosData["PB1-003"].solId, "SOL-SB7U9F", "el SOL de Kevin no tenía que cambiar");
  const post = llamadas.find((l) => l.metodo === "POST");
  assert.ok(post, "no se hizo el POST a /api/foto");
  assert.equal(post.cuerpo.id, "SOL-SB7U9F", "el POST no lleva el SOL de Kevin");
  assert.equal(post.cuerpo.rol, "qr-deposito", "el POST no lleva el rol qr-deposito");
});

test("subirFotoDuenoDataUrl rechaza rol inválido, foto inválida y cliente sin código", async () => {
  const { ctx } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  const llamadas = [];
  ctx.fetch = mockFetchSubida(llamadas);
  const errRol = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "foto-rara", "data:image/jpeg;base64,AAA", null);', ctx);
  assert.equal(errRol.ok, false, "un rol inválido no tenía que subir");
  const errFoto = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "fotoSolicitante", "no-es-una-foto", null);', ctx);
  assert.equal(errFoto.ok, false, "una foto inválida no tenía que subir");
  const errSinCodigo = await vm.runInContext('subirFotoDuenoDataUrl("99999999", "fotoSolicitante", "data:image/jpeg;base64,AAA", null);', ctx);
  assert.equal(errSinCodigo.ok, false, "un cliente sin código no tenía que subir fotos");
  assert.equal(llamadas.filter((l) => l.metodo === "POST").length, 0, "ningún rechazo tenía que tocar el servidor");
  assert.equal(ctx.codigosData["PB1-002"].solId, "", "los rechazos no tenían que crear un SOL");
});

test("subirFotoDuenoDataUrl: si el servidor falla, avisa y el SOL queda ligado para reintentar", async () => {
  const { ctx } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  ctx.fetch = async () => ({ ok: false, json: async () => ({ ok: false }) });
  const estado = { textContent: "" };
  ctx.estadoPrueba = estado;
  const res = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "fotoSolicitante", "data:image/jpeg;base64,AAA", estadoPrueba);', ctx);
  assert.equal(res.ok, false, "con el servidor caído tenía que fallar");
  assert.ok(estado.textContent.includes("No se pudo subir"), "falta el aviso claro: " + estado.textContent);
  assert.match(ctx.codigosData["PB1-002"].solId, /^SOL-[A-Z0-9]{6}$/, "el SOL creado tiene que quedar ligado para reintentar");
});

test("el control Vincular no acepta los nombres UUID de las fotos de Rosa María (no son códigos SOL)", () => {
  const { ctx } = prepararFirmas({ codigos: { "PB1-002": codigoRosaMaria() } });
  for (const uuid of Object.values(UUID_ROSA)) {
    const err = vm.runInContext('vincularFotosCliente("6350250", ' + JSON.stringify(uuid) + ');', ctx);
    assert.ok(err, "el UUID " + uuid + " no tenía que aceptarse como código SOL");
  }
  assert.equal(ctx.codigosData["PB1-002"].solId, "", "ningún UUID tenía que quedar ligado");
});

test("el cableado de subir fotos está en Historial y en Firmas, junto al de vincular", () => {
  assert.ok(html.includes("function subirFotoDuenoDataUrl"), "falta subirFotoDuenoDataUrl");
  assert.ok(html.includes("function cablearSubirFotosDueno"), "falta cablearSubirFotosDueno");
  assert.ok(html.includes("function achicarFotoDueno"), "falta achicarFotoDueno");
  assert.ok(html.includes("function solIdOcrearParaCliente"), "falta solIdOcrearParaCliente");
  const iH = html.indexOf("cablearVincularFotos(contC, abrirDetallePorId);");
  const jH = html.indexOf("cablearSubirFotosDueno(contC, abrirDetallePorId);", iH);
  assert.ok(iH !== -1 && jH !== -1 && jH > iH, "en Historial falta cablearSubirFotosDueno junto al de vincular");
  const iF = html.indexOf("cablearVincularFotos(cont, abrirDetallePorId);");
  const jF = html.indexOf("cablearSubirFotosDueno(cont, abrirDetallePorId);", iF);
  assert.ok(iF !== -1 && jF !== -1 && jF > iF, "en Firmas falta cablearSubirFotosDueno junto al de vincular");
});

test("Rosa María: después de subir su foto actual, su icono redondo queda ligado a su SOL", async () => {
  const prep = prepararHistorial({
    codigos: { "PB1-002": codigoRosaMaria() },
    histData: { clientes: {} },
  });
  const { ctx, registro } = prep;
  assert.ok(registro.histClientes.innerHTML.includes('data-avatar-sol=""'), "antes de subir, el avatar no tenía SOL");
  const llamadas = [];
  const fetchOriginal = ctx.fetch;
  ctx.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    if (metodo === "POST" && url === "/api/foto") {
      const cuerpo = JSON.parse(opts.body);
      llamadas.push({ url, metodo, cuerpo });
      return { ok: true, json: async () => ({ ok: true, id: cuerpo.id, rol: cuerpo.rol, url: "/api/foto/" + cuerpo.id + "/" + cuerpo.rol }) };
    }
    return fetchOriginal(url, opts);
  };
  const res = await vm.runInContext('subirFotoDuenoDataUrl("6350250", "fotoSolicitante", "data:image/jpeg;base64,AAA", null);', ctx);
  assert.equal(res.ok, true, "la subida devolvió error: " + JSON.stringify(res));
  assert.ok(registro.histClientes.innerHTML.includes('data-avatar-sol="' + res.solId + '"'), "después de subir, el icono redondo no quedó ligado al SOL nuevo");
  assert.ok(registro.histClientes.innerHTML.includes("Rosa María Nallar Salvatierra"), "Rosa María tiene que seguir en la lista");
});

/* ===== Regresión 2026-12-08: el render al cargar rompía todo el script =====
   El cambio de las fotos del dueño (12:53) metió CAMPOS_SUBIR_DUENO en
   detalleCliente, pero la lista se definía DESPUÉS del llamado a
   renderFirmasEventos() al cargar: valía undefined, el .map() tiraba
   TypeError y el script entero moría en esa línea. No se veía Firmas,
   no se veía Historial, no se cableaba "Mi historial" y los botones del
   final nunca aparecían. Las pruebas de slices no lo vieron porque en
   el arnés la lista ya estaba definida cuando corría el render. */

test("orden de carga: CAMPOS_SUBIR_DUENO se define antes del primer renderFirmasEventos()", () => {
  const def = html.indexOf("var CAMPOS_SUBIR_DUENO = [");
  assert.ok(def !== -1, "falta la definición de CAMPOS_SUBIR_DUENO");
  const carga = html.indexOf("completarEventosFirmaDesdeFirmas();\n  renderFirmasEventos();");
  assert.ok(carga !== -1, "falta el llamado a renderFirmasEventos al cargar");
  assert.ok(def < carga, "CAMPOS_SUBIR_DUENO tiene que definirse ANTES del render al cargar: si no, detalleCliente lo encuentra undefined y el script muere al cargar (no se ve Firmas, ni Historial, ni se cablea Mi historial)");
  assert.equal(html.split("var CAMPOS_SUBIR_DUENO = [").length - 1, 1, "CAMPOS_SUBIR_DUENO tiene que definirse una sola vez");
});

/* Las funciones REALES de la planilla (no los mocks de prepararFirmas):
   pbFilasPlanilla, sumarMeses, isoDeVenc, fechaBonita y diasEntre. */
function prepararPlanillaReal() {
  const ctx = { console };
  vm.createContext(ctx);
  correrSlice(ctx, "  var PERFILES = {", "  function pbTramoPara(monto){");
  correrSlice(ctx, "  function pbTramoPara(monto){", "  function pbNivelDeTramo(hasta){");
  correrSlice(ctx, "  function pbPerfilPlanilla(datos){", "  /* ---------- Eventos de firma");
  correrSlice(ctx, "  function r2(n){", "  function planillaPDFBlob(datos, codigo, firmadaEl){");
  correrSlice(ctx, "  function fechaBonita(iso){", "  function hashStr(s){");
  correrSlice(ctx, "  function hoyISO(){", "  /* Días que un código lleva esperando");
  return ctx;
}

test("vencimientos reales: sumarMeses + isoDeVenc + fechaBonita + diasEntre (Rosa María y Kevin)", () => {
  const ctx = prepararPlanillaReal();
  const rosa = vm.runInContext('pbFilasPlanilla({ m: 2500, p: 6, nv: "regular", f: "2027-01-07" })', ctx);
  assert.equal(rosa.filas.length, 6, "Rosa María: 6 cuotas");
  assert.equal(rosa.filas[0].venc, "07/01/2027", "sumarMeses devuelve dd/mm/aaaa");
  assert.equal(rosa.filas[5].venc, "07/06/2027", "la última cuota de Rosa María vence en junio");
  assert.equal(vm.runInContext('isoDeVenc("07/01/2027")', ctx), "2027-01-07", "isoDeVenc pasa dd/mm/aaaa a ISO");
  assert.equal(vm.runInContext('isoDeVenc("2027-01-07")', ctx), "2027-01-07", "isoDeVenc acepta ISO");
  assert.equal(vm.runInContext('fechaBonita(isoDeVenc("07/01/2027"))', ctx), "07/01/2027", "la fecha bonita no puede salir undefined");
  assert.ok(!vm.runInContext('fechaBonita(isoDeVenc("07/01/2027"))', ctx).includes("undefined"), "nada de undefined en la fecha");
  assert.equal(vm.runInContext('diasEntre(isoDeVenc("07/01/2027"), "2026-12-08")', ctx), -30, "los días no pueden ser NaN");
  const kevin = vm.runInContext('pbFilasPlanilla({ m: 700, p: 3, nv: "malo", f: "2027-01-08", ti: 0.034, tc: 0.046 })', ctx);
  assert.equal(kevin.filas.length, 3, "Kevin: 3 cuotas");
  assert.equal(kevin.filas[0].cuota, 289.33, "la primera cuota de Kevin con su tasa guardada");
  assert.equal(vm.runInContext('fechaBonita(isoDeVenc("08/01/2027"))', ctx), "08/01/2027", "la fecha de Kevin también");
});

/* El resumen Hoy y el detalle con la planilla REAL (no los mocks): las
   fechas de vencimiento se comparan en ISO y se muestran bien. */
test("resumen Hoy y detalle con la planilla REAL: fechas bien y sin NaN (Rosa María y Kevin)", () => {
  const { ctx, registro } = prepararHistorial({
    codigos: {
      "PB1-002": codigoRosaMaria(),
      "PB1-003": codigoKevin(),
    },
    histData: { clientes: {} },
  });
  // Reemplazar los mocks por las funciones reales de la página.
  correrSlice(ctx, "  var PERFILES = {", "  function pbTramoPara(monto){");
  correrSlice(ctx, "  function pbTramoPara(monto){", "  function pbNivelDeTramo(hasta){");
  correrSlice(ctx, "  function pbPerfilPlanilla(datos){", "  /* ---------- Eventos de firma");
  correrSlice(ctx, "  function r2(n){", "  function planillaPDFBlob(datos, codigo, firmadaEl){");
  correrSlice(ctx, "  function sumarMeses(iso, n){", "  function hashStr(s){");
  correrSlice(ctx, "  function hoyISO(){", "  /* Días que un código lleva esperando");
  vm.runInContext("renderHistorial(); renderResumenHoy();", ctx);
  const hist = registro.histClientes.innerHTML;
  assert.ok(hist.includes("vence 05/12/2026"), "la próxima cuota de Rosa María tiene que decir 05/12/2026");
  assert.ok(hist.includes("vence 08/01/2027"), "la próxima cuota de Kevin tiene que decir 08/01/2027");
  assert.ok(!hist.includes("undefined/undefined"), "nada de undefined en las fechas del detalle");
  assert.ok(!hist.includes("NaN"), "nada de NaN en el detalle");
  const hoy = registro.resumenHoy.innerHTML;
  assert.ok(!hoy.includes("undefined"), "nada de undefined en el resumen Hoy: " + hoy);
  assert.ok(!hoy.includes("NaN"), "nada de NaN en el resumen Hoy: " + hoy);
  assert.ok(hoy.includes("Atrasados:"), "la primera cuota de Rosa María (05/12/2026) está atrasada y tiene que salir: " + hoy);
  assert.ok(!hoy.includes("Kevin Alejandro"), "la primera cuota de Kevin (08/01/2027) todavía no vence, no tiene que salir como atrasada: " + hoy);
});
