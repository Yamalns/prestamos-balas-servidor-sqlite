// test/aviso-firma.test.js — Que el cliente firme de verdad en el link
// (decisión de Yamal, 2026-12-08).
//
// Problema: los clientes descargaban la planilla que les llegaba por
// WhatsApp y creían que con eso ya habían firmado, pero nunca volvían
// al link a tocar «Aceptar y firmar mi planilla», así que en el sistema
// no quedaba la firma. La explicación ya existía, pero enterrada al
// final y no la leían. Tres cambios:
//   1) El mensaje de WhatsApp de aprobación EMPIEZA con el aviso, en
//      las dos variantes (completa y parcial).
//   2) La planilla PDF lleva un cuadro GRANDE arriba de todo con el
//      aviso (solo la planilla sin firmar: la firmada ya trae su banda
//      «FIRMADA POR EL CLIENTE» y el aviso sería falso ahí).
//   3) En el registro de códigos del dueño, cada código sin firmar
//      muestra hace cuántos días espera («Sin firmar — hace 3 días»);
//      sin fecha guardada, solo «Sin firmar», sin inventar fecha.
//
// Los tests extraen el código real de public/index.html y lo corren en
// Node, como hacen test/tramos-tasa.test.js y
// test/calculadora-tramos.test.js.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

const AVISO_WA =
  "¡FUE APROBADO! Entrá al link y tocá ACEPTAR Y FIRMAR — eso firma tu préstamo. Solo descargar la planilla NO firma nada.";

function lineaCompleta(texto, marca) {
  const i = texto.indexOf(marca);
  assert.ok(i !== -1, "no se encontró: " + marca);
  const j = texto.indexOf("\n", i);
  return texto.slice(i, j === -1 ? undefined : j);
}

// --- (1) Mensaje de WhatsApp de aprobación ---------------------------

const inicioMsg = html.indexOf('var AVISO_FIRMA_WA = "');
assert.ok(inicioMsg !== -1, "no se encontró AVISO_FIRMA_WA");
const finMsg = html.indexOf('a tu cuenta.");', inicioMsg);
assert.ok(finMsg !== -1, "no se encontró el fin del mensaje de aprobación");
const trozoMsg = html.slice(inicioMsg, finMsg + 'a tu cuenta.");'.length);

function fmt(n) {
  return (
    "Bs " +
    n.toLocaleString("es-BO", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function mensajeAprobacion(o) {
  const fn = new Function(
    "fmt",
    "datos",
    "monto",
    "plazo",
    "p",
    "esParcial",
    "solicitado",
    "linkFirma",
    "depTxt",
    "codigo",
    trozoMsg + "\nreturn msgWa;"
  );
  return fn(
    fmt,
    o.datos,
    o.monto,
    o.plazo,
    o.p,
    o.esParcial,
    o.solicitado,
    o.linkFirma,
    o.depTxt,
    o.codigo
  );
}

const baseMsg = {
  datos: { n: "Rosa María" },
  monto: 1000,
  plazo: 3,
  p: { nombre: "Regular / Nuevo" },
  solicitado: 1000,
  linkFirma: "https://prestamosbalas.com#firma-PB1-001",
  depTxt: "",
  codigo: "PB1-001",
};

test("mensaje de aprobación completa: empieza con el aviso de firma", () => {
  const msg = mensajeAprobacion({ ...baseMsg, esParcial: false });
  assert.ok(
    msg.indexOf(AVISO_WA) === 0,
    "el aviso debe ser lo primero del mensaje, antes que el saludo"
  );
  assert.ok(
    msg.indexOf("Hola Rosa María, ¡tu préstamo de Préstamos Balas está APROBADO!") !== -1,
    "el resto del mensaje no debe cambiar"
  );
  assert.ok(msg.indexOf("TU CÓDIGO DE FIRMA: PB1-001") !== -1);
  assert.ok(msg.indexOf("https://prestamosbalas.com#firma-PB1-001") !== -1);
});

test("mensaje de aprobación parcial: empieza con el mismo aviso", () => {
  const msg = mensajeAprobacion({
    ...baseMsg,
    esParcial: true,
    solicitado: 2500,
  });
  assert.ok(
    msg.indexOf(AVISO_WA) === 0,
    "el aviso debe ser lo primero también en la aprobación parcial"
  );
  assert.ok(msg.indexOf("Pediste Bs 2.500,00") !== -1);
  assert.ok(msg.indexOf("sí te podemos ofrecer Bs 1.000,00") !== -1);
  assert.ok(msg.indexOf("TU CÓDIGO DE FIRMA: PB1-001") !== -1);
});

test("el aviso de firma está definido con el texto exacto aprobado", () => {
  assert.ok(
    html.indexOf('var AVISO_FIRMA_WA = "' + AVISO_WA + '";') !== -1,
    "AVISO_FIRMA_WA debe tener el texto exacto"
  );
});

// --- (2) Planilla PDF con el cuadro de aviso --------------------------

const inicioReglas = html.indexOf("var PERFILES = {");
const finReglas = html.indexOf("/* == fin reglas de crédito == */", inicioReglas);
assert.ok(inicioReglas !== -1 && finReglas > inicioReglas);
const trozoReglas = html.slice(inicioReglas, finReglas);

const trozoDesglose =
  lineaCompleta(html, "var DESGLOSE = [") +
  "\n" +
  lineaCompleta(html, "function fmt(n){") +
  "\n" +
  lineaCompleta(html, "function fmtPct(x){");

const inicioPdf = html.indexOf("var PDF_ESPECIALES = {");
// La región del PDF se parte en dos: entre descargarPDF y
// pbFilasPlanilla está la sección del enlace público, que toca
// `document` a nivel superior y no hace falta para la planilla.
const finPdf1 = html.indexOf(
  "/* ---------- Enlace público de la página (para firmar) ----------",
  inicioPdf
);
const inicioPdf2 = html.indexOf("function r2(n){", finPdf1);
// Se llega hasta la sección del código de aprobación para incluir
// fechaBonita y sumarMeses, que usa pbFilasPlanilla para los vencimientos.
const finPdf = html.indexOf(
  "/* ---------- Código de aprobación",
  inicioPdf2
);
assert.ok(inicioPdf !== -1 && finPdf1 > inicioPdf);
assert.ok(inicioPdf2 !== -1 && finPdf > inicioPdf2);
const trozoPdf =
  html.slice(inicioPdf, finPdf1) + "\n" + html.slice(inicioPdf2, finPdf);

const fabricaPdf = new Function(
  "window",
  trozoReglas +
    "\n" +
    trozoDesglose +
    "\n" +
    trozoPdf +
    "\nreturn { planillaPDFBlob };"
);
// preloadPdfImage se frena solo si window.fetch no existe.
const { planillaPDFBlob } = fabricaPdf({ fetch: undefined });

const datosPlanilla = {
  n: "Rosa María",
  ci: "1234567",
  m: 1000,
  p: 3,
  nv: "regular",
  f: "2026-12-08",
  g: "",
  db: "",
  dc: "",
  dt: "",
  dq: 0,
  ti: 0.0298,
  tc: 0.0402,
};

async function bytesPdf(blob) {
  return Buffer.from(await blob.arrayBuffer());
}

test("planilla sin firmar: el cuadro de aviso está arriba de todo en el PDF", async () => {
  const buf = await bytesPdf(planillaPDFBlob(datosPlanilla, "PB1-001", ""));
  // El cuerpo del aviso se envuelve en dos líneas, así que las palabras
  // se buscan por separado; el título no se parte nunca.
  const iTitulo = buf.indexOf("ATENCI");
  assert.ok(iTitulo !== -1, "falta el título ¡ATENCIÓN! del cuadro");
  assert.ok(buf.indexOf("Esto todav") !== -1, "falta el texto del aviso");
  assert.ok(buf.indexOf("Para firmar: abr") !== -1, "falta cómo firmar");
  assert.ok(buf.indexOf("ACEPTAR") !== -1, "falta ACEPTAR en el aviso");
  assert.ok(buf.indexOf("FIRMAR") !== -1, "falta FIRMAR en el aviso");
  // El aviso va antes que el contenido de la planilla.
  const iCuotas = buf.indexOf("DETALLE DE CUOTAS");
  assert.ok(iCuotas !== -1, "no se encontró el detalle de cuotas");
  assert.ok(iTitulo < iCuotas, "el aviso debe ir antes del detalle de cuotas");
});

test("planilla firmada: sin cuadro de aviso, con su banda de firmada", async () => {
  const buf = await bytesPdf(
    planillaPDFBlob(datosPlanilla, "PB1-001", "08/12/2026")
  );
  assert.equal(
    buf.indexOf("ACEPTAR"),
    -1,
    "la planilla firmada no debe llevar el aviso (ya está firmada)"
  );
  assert.equal(
    buf.indexOf("ATENCI"),
    -1,
    "la planilla firmada no debe llevar el título del aviso"
  );
  assert.ok(
    buf.indexOf("FIRMADA POR EL CLIENTE") !== -1,
    "la planilla firmada debe llevar su banda"
  );
});

// --- (3) Días de espera en el registro de códigos ---------------------

const inicioEspera = html.indexOf("function hoyISO(){");
const finEspera = html.indexOf("var NIVEL_CORTO", inicioEspera);
assert.ok(inicioEspera !== -1 && finEspera > inicioEspera);
const trozoEspera = html.slice(inicioEspera, finEspera);
const { textoEsperaFirma } = new Function(
  trozoEspera + "\nreturn { textoEsperaFirma };"
)();

function isoHace(dias) {
  const d = new Date();
  d.setDate(d.getDate() - dias);
  return (
    d.getFullYear() +
    "-" +
    ("0" + (d.getMonth() + 1)).slice(-2) +
    "-" +
    ("0" + d.getDate()).slice(-2)
  );
}

test("textoEsperaFirma: hoy, 1 día y varios días", () => {
  assert.equal(textoEsperaFirma(isoHace(0)), "Sin firmar — hoy");
  assert.equal(textoEsperaFirma(isoHace(1)), "Sin firmar — hace 1 día");
  assert.equal(textoEsperaFirma(isoHace(3)), "Sin firmar — hace 3 días");
  assert.equal(textoEsperaFirma(isoHace(30)), "Sin firmar — hace 30 días");
});

test("textoEsperaFirma: sin fecha guardada no inventa días", () => {
  assert.equal(textoEsperaFirma(""), "Sin firmar");
  assert.equal(textoEsperaFirma(undefined), "Sin firmar");
  assert.equal(textoEsperaFirma(null), "Sin firmar");
  assert.equal(textoEsperaFirma("sin-fecha"), "Sin firmar");
});

test("renderCodigos usa el texto de espera y ya no dice 'Emitido · sin firmar'", () => {
  assert.ok(
    html.indexOf("esc(textoEsperaFirma(r.emitido))") !== -1,
    "renderCodigos debe mostrar los días de espera"
  );
  assert.equal(
    html.indexOf("Emitido · sin firmar"),
    -1,
    "el texto viejo no debe quedar en la página"
  );
});
