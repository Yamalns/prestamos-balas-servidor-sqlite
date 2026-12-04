// parchear-pagina.js — Genera public/index.html (versión con servidor)
// a partir del export fresco de la página v25 del artefacto.
//
// Uso:
//   node scripts/parchear-pagina.js [ruta-del-export-v25]
//
// Cambios que aplica (y nada más):
//   1. Enlace del dominio: cuando la página corre en prestamosbalas.com,
//      el enlace de aprobación de WhatsApp es siempre
//      https://prestamosbalas.com#firma-PB1-XXX (con el código dentro),
//      nunca el de Muse, aunque en el teléfono haya un enlace viejo
//      de Muse guardado.
//   2. Capa con servidor: los guardados (códigos, firmas, comprobantes,
//      historial) además de escribirse en el teléfono se mandan al
//      servidor (/api/estado), que une lo de todos los aparatos. Al
//      arrancar y cada 30 segundos la página se sincroniza. Si el
//      servidor no responde, todo sigue funcionando en modo local,
//      como la versión estática.
//   3. Respaldo: el JSON de respaldo ahora incluye también las firmas
//      (versión 4, compatible con respaldos viejos al importar).
//
// El script falla si algún ancla no se encuentra exactamente una vez:
// así un cambio en la página original no se parchea a medias.

const fs = require("fs");
const path = require("path");

const ORIGEN =
  process.argv[2] ||
  path.join(
    __dirname,
    "..",
    "..",
    "..",
    "your_files",
    "prestamos-balas-pagina-web",
    "prestamos-balas-pagina-web.html"
  );
const DESTINO = path.join(__dirname, "..", "public", "index.html");

function reemplazar(texto, ancla, nuevo, nombre) {
  const partes = texto.split(ancla);
  if (partes.length !== 2) {
    throw new Error(
      "Ancla de '" + nombre + "' encontrada " + (partes.length - 1) + " veces (se esperaba 1)."
    );
  }
  return partes[0] + nuevo + partes[1];
}

let html = fs.readFileSync(ORIGEN, "utf8");

// La fuente tiene que ser la v25: trae la casilla de depósito.
if (html.indexOf("¿A dónde te depositamos el préstamo?") === -1) {
  throw new Error("El export no parece ser la v25: falta la casilla de depósito.");
}

// --- 1. Enlace del dominio --------------------------------------------
html = reemplazar(
  html,
  `  function detectarEnlacePagina(){
    try {
      var loc = window.location;
      if (loc.protocol !== "http:" && loc.protocol !== "https:") return "";`,
  `  /* Dominio oficial (versión con servidor): cuando la página corre en
     prestamosbalas.com, el enlace de aprobación es siempre el del
     dominio, con el código dentro (#firma-PB1-XXX), nunca el de Muse. */
  var DOMINIO_OFICIAL = "https://prestamosbalas.com";
  function esDominioOficial(host){
    host = String(host || "").toLowerCase();
    return host === "prestamosbalas.com" || host.slice(-19) === ".prestamosbalas.com";
  }
  function detectarEnlacePagina(){
    try {
      var loc = window.location;
      if (loc.protocol !== "http:" && loc.protocol !== "https:") return "";
      if (esDominioOficial(loc.host)) return DOMINIO_OFICIAL;`,
  "detección del enlace (dominio)"
);

html = reemplazar(
  html,
  `  function enlaceBasePagina(){
    return paginaLinkGuardado || paginaLinkDetectado;
  }`,
  `  function enlaceBasePagina(){
    /* En el dominio, el enlace del dominio manda siempre: un enlace
       viejo de Muse guardado en este teléfono no lo puede tapar. */
    if (paginaLinkDetectado === DOMINIO_OFICIAL) return DOMINIO_OFICIAL;
    return paginaLinkGuardado || paginaLinkDetectado;
  }`,
  "enlace base (dominio primero)"
);

html = reemplazar(
  html,
  `    if (paginaLinkGuardado){
      apLinkEstado.textContent = "Se usa el enlace de respaldo que pegaste: " + paginaLinkGuardado + " — ese va a salir en el mensaje de WhatsApp de cada aprobación. Para volver al enlace automático, borrá el contenido de la casilla.";
    } else if (paginaLinkDetectado){`,
  `    if (paginaLinkDetectado === DOMINIO_OFICIAL){
      apLinkEstado.textContent = "Enlace del dominio: " + DOMINIO_OFICIAL + " — es el que va en el mensaje de WhatsApp de cada aprobación, con el código del cliente ya cargado. El cliente firma en prestamosbalas.com.";
    } else if (paginaLinkGuardado){
      apLinkEstado.textContent = "Se usa el enlace de respaldo que pegaste: " + paginaLinkGuardado + " — ese va a salir en el mensaje de WhatsApp de cada aprobación. Para volver al enlace automático, borrá el contenido de la casilla.";
    } else if (paginaLinkDetectado){`,
  "texto de estado del enlace (dominio)"
);

// --- 2. Respaldo con firmas --------------------------------------------
html = reemplazar(
  html,
  `var texto = JSON.stringify({ app: "prestamos-balas", tipo: "historial-de-pagos", version: 3, clientes: histData.clientes, codigos: codigosData, comprobantes: compData }, null, 2);`,
  `var texto = JSON.stringify({ app: "prestamos-balas", tipo: "historial-de-pagos", version: 4, clientes: histData.clientes, codigos: codigosData, comprobantes: compData, firmas: firmasData }, null, 2);`,
  "respaldo con firmas"
);

html = reemplazar(
  html,
  `        if (d.comprobantes && d.comprobantes.items && typeof d.comprobantes.items.length === "number"){
          compData = d.comprobantes;
          compSave();
          renderComprobantes();
          renderReciboEstado();
        }`,
  `        if (d.comprobantes && d.comprobantes.items && typeof d.comprobantes.items.length === "number"){
          compData = d.comprobantes;
          compSave();
          renderComprobantes();
          renderReciboEstado();
        }
        if (d.firmas && typeof d.firmas === "object"){
          firmasData = d.firmas;
          firmasSave();
        }`,
  "importar firmas del respaldo"
);

// --- 3. Capa con servidor ----------------------------------------------
const CAPA_SERVIDOR = `
  /* ===== Capa con servidor (versión con servidor, prestamosbalas.com) =====
     La página sigue guardando todo en este teléfono (localStorage) como
     antes, pero además lo manda al servidor: al arrancar, cada vez que
     algo cambia y cada 30 segundos. El servidor une lo de todos los
     aparatos y devuelve el estado completo, que es la verdad para
     todos. Si el servidor no responde, la página sigue funcionando en
     modo local, como la versión estática: nada se pierde, y lo que se
     hizo sin conexión sube en cuanto vuelve a haber. */
  var PB_SERVIDOR = { activo: false, version: 0 };
  var pbCambiosLocales = false;
  var pbEnvioEnCurso = false;
  var pbEnvioPendiente = false;
  var pbEnvioTimer = null;

  var _codigosSave = codigosSave;
  var _firmasSave = firmasSave;
  var _compSave = compSave;
  var _histSave = histSave;

  codigosSave = function(){ _codigosSave(); pbMarcarCambio(); };
  firmasSave = function(){ _firmasSave(); pbMarcarCambio(); };
  compSave = function(){ _compSave(); pbMarcarCambio(); };
  histSave = function(){ _histSave(); pbMarcarCambio(); };

  function pbMarcarCambio(){
    pbCambiosLocales = true;
    if (!PB_SERVIDOR.activo || pbEnvioTimer) return;
    pbEnvioTimer = setTimeout(function(){ pbEnvioTimer = null; pbEnviarEstado(); }, 400);
  }

  function pbAplicarEstado(res){
    if (!res || typeof res !== "object") return;
    if (res.codigos && typeof res.codigos === "object") codigosData = res.codigos;
    if (res.firmas && typeof res.firmas === "object") firmasData = res.firmas;
    if (res.comprobantes && res.comprobantes.items) compData = res.comprobantes;
    if (res.historial && res.historial.clientes) histData = res.historial;
    if (typeof res.version === "number") PB_SERVIDOR.version = res.version;
    _codigosSave(); _firmasSave(); _compSave(); _histSave();
    try { renderCodigos(); } catch(e){}
    try { renderHistorial(); } catch(e){}
    try { renderComprobantes(); } catch(e){}
    try { renderReciboEstado(); } catch(e){}
  }

  function pbEnviarEstado(){
    if (pbEnvioEnCurso) { pbEnvioPendiente = true; return; }
    pbEnvioEnCurso = true;
    pbCambiosLocales = false;
    fetch("/api/estado", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigos: codigosData, firmas: firmasData, comprobantes: compData, historial: histData }) })
      .then(function(r){ if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function(res){
        PB_SERVIDOR.activo = true;
        if (res.renombrados && Object.keys(res.renombrados).length) {
          try { console.log("Préstamos Balas: el servidor renombró códigos en conflicto", res.renombrados); } catch(e){}
        }
        pbAplicarEstado(res);
      })
      .catch(function(){ PB_SERVIDOR.activo = false; pbCambiosLocales = true; })
      .then(function(){
        pbEnvioEnCurso = false;
        if (pbEnvioPendiente) { pbEnvioPendiente = false; pbEnviarEstado(); }
      });
  }

  function pbSondear(){
    if (pbEnvioEnCurso) return;
    if (pbCambiosLocales || !PB_SERVIDOR.activo) { pbEnviarEstado(); return; }
    fetch("/api/estado", { cache: "no-store" })
      .then(function(r){ if (!r.ok) throw new Error("http " + r.status); return r.json(); })
      .then(function(res){
        if (typeof res.version === "number" && res.version !== PB_SERVIDOR.version) pbAplicarEstado(res);
      })
      .catch(function(){ PB_SERVIDOR.activo = false; });
  }

  /* Arranque: se manda lo guardado en este teléfono al servidor, que lo
     une con lo de los demás aparatos y devuelve el estado completo. */
  pbEnviarEstado();
  setInterval(function(){ if (document.visibilityState === "visible") pbSondear(); }, 30000);
`;

const idxCierre = html.lastIndexOf("</script>");
if (idxCierre === -1) throw new Error("No se encontró </script> en la página.");
html = html.slice(0, idxCierre) + CAPA_SERVIDOR + html.slice(idxCierre);

// Marca de origen, DESPUÉS del doctype (un comentario antes del
// doctype pondría la página en modo quirks y cambiaría el diseño).
const marca =
  "<!-- Versión con servidor de Préstamos Balas, generada desde el export v25 del artefacto (scripts/parchear-pagina.js). No editar a mano: volvé a correr el script. -->\n";
const mDoctype = html.match(/<!doctype html>\s*/i);
if (!mDoctype || mDoctype.index !== 0) {
  throw new Error("La página no empieza con el doctype esperado.");
}
html =
  html.slice(0, mDoctype.index + mDoctype[0].length) +
  marca +
  html.slice(mDoctype.index + mDoctype[0].length);

fs.mkdirSync(path.dirname(DESTINO), { recursive: true });
fs.writeFileSync(DESTINO, html, "utf8");
console.log("OK: " + DESTINO + " (" + html.length + " caracteres)");
console.log("Verificaciones:");
console.log("  - DOMINIO_OFICIAL:", html.indexOf("DOMINIO_OFICIAL") !== -1);
console.log("  - /api/estado:", html.indexOf("/api/estado") !== -1);
console.log("  - pbAplicarEstado:", html.indexOf("pbAplicarEstado") !== -1);
console.log(
  "  - enlace base con dominio primero:",
  html.indexOf(
    "if (paginaLinkDetectado === DOMINIO_OFICIAL) return DOMINIO_OFICIAL;"
  ) !== -1
);
