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
    if (res.config && typeof res.config === "object" && typeof pbFusionarConfig === "function" && typeof configData !== "undefined"){
      var cfgNuevo = pbFusionarConfig(pbNormalizarConfig(res.config), configData);
      if (JSON.stringify(cfgNuevo) !== JSON.stringify(configData)){
        configData = cfgNuevo;
        if (typeof configGuardarLocal === "function") configGuardarLocal();
        if (typeof configAplicar === "function") configAplicar();
      }
    }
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
    fetch("/api/estado", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ codigos: codigosData, firmas: firmasData, comprobantes: compData, historial: histData, config: configData }) })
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

// --- 4. Ajustes del negocio: QR de pago y WhatsApp en el servidor ------
// Antes el panel del dueño cambiaba el QR y el WhatsApp solo en el
// navegador de esa visita (el QR ni siquiera se guardaba: era solo un
// object URL en memoria). Ahora el QR se sube al servidor
// (/api/qr-pago) y los números se guardan en la config del estado
// (/api/estado), así todos los aparatos ven lo mismo. La config vive
// en db.js (servidor) y en el bloque puro de la página; si cambia su
// forma, hay que cambiar las dos.

html = reemplazar(
  html,
  `<strong id="waContactNum">+1 775 400 8337</strong></a>: ahí llegan tu solicitud`,
  `<strong id="waContactNum">+1 775 400 8337</strong></a><span id="waContactExtra"></span>: ahí llegan tu solicitud`,
  "contacto: span de números extra"
);

html = reemplazar(
  html,
  `<details class="qr-admin owner-only" id="waAdmin">
          <summary>Ajuste del negocio — Cambiar el WhatsApp</summary>
          <p>Las solicitudes llegan al WhatsApp <strong id="waAdminActual">+1 775 400 8337</strong>. Si cambiás de número, escribí el nuevo acá (con código de país) y tocá «Aplicar»: los botones de envío y el número de contacto se actualizan al instante en esta visita.</p>
          <div class="f">
            <label for="waInput">Nuevo número de WhatsApp</label>
            <input type="tel" id="waInput" inputmode="tel" placeholder="Ej.: +1 775 400 8337" autocomplete="off">
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px">
            <button type="button" class="btn btn-navy" id="btnWaApply">Aplicar número nuevo</button>
            <button type="button" class="btn btn-line" id="btnWaRestore">Restaurar número oficial</button>
          </div>
          <p class="qr-admin-status" id="waAdminStatus" aria-live="polite"></p>
        </details>`,
  `<details class="qr-admin owner-only" id="waAdmin">
          <summary>Ajuste del negocio — WhatsApp del negocio</summary>
          <p>Las solicitudes llegan a estos números de WhatsApp: <strong id="waAdminActual">+1 775 400 8337</strong>. El primero es el principal. Agregá más números si querés: todos se ven en la página y quedan guardados en el servidor para todos.</p>
          <div id="waListaAdmin" style="margin:4px 0 12px"></div>
          <div class="f">
            <label for="waInput">Agregar otro número de WhatsApp</label>
            <input type="tel" id="waInput" inputmode="tel" placeholder="Ej.: +591 700 00000" autocomplete="off">
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:6px">
            <button type="button" class="btn btn-navy" id="btnWaApply">Agregar número</button>
            <button type="button" class="btn btn-line" id="btnWaRestore">Restaurar número oficial</button>
          </div>
          <p class="qr-admin-status" id="waAdminStatus" aria-live="polite"></p>
        </details>`,
  "panel: WhatsApp como lista"
);

html = reemplazar(
  html,
  `<p>El QR actual vence el <strong>01/08/2027</strong>. Cuando se venza, subí acá la imagen del QR nuevo y reemplazá la fecha: el QR de arriba se actualiza al instante en esta visita, sin rehacer la página.</p>`,
  `<p>El QR actual vence el <strong id="qrVenceAdmin">01/08/2027</strong>. Cuando se venza, subí acá la imagen del QR nuevo y reemplazá la fecha: el QR de arriba se actualiza para todos en cuanto se guarda en el servidor, sin rehacer la página.</p>`,
  "panel: texto del QR"
);

html = reemplazar(
  html,
  `  /* ---------- WhatsApp del negocio ---------- */`,
  `  /* == inicio ajustes del negocio (QR y WhatsApp en el servidor) ==
     Funciones puras (no usan document ni localStorage) para poder
     probarlas en Node: las mismas reglas viven en db.js (servidor) y
     acá (página); si cambia la forma de la config, hay que cambiar
     las dos. La config es { whatsapp: [dígitos...], qrVersion: "",
     qrVence: "AAAA-MM-DD" o "", actualizadoEn: "" }. Lista vacía y
     qrVersion vacío = los valores oficiales de la página. */
  var WA_MAX_NUMEROS = 5;
  function pbConfigVacia(){ return { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" }; }
  function pbNumeroWhatsAppValido(d){ d = String(d || "").replace(/\\D/g, ""); return d.length >= 8 && d.length <= 15; }
  function pbNormalizarConfig(c){
    var out = pbConfigVacia();
    if (!c || typeof c !== "object") return out;
    if (Array.isArray(c.whatsapp)){
      var vistos = {};
      c.whatsapp.forEach(function(n){
        var d = String(n || "").replace(/\\D/g, "");
        if (d.length >= 8 && d.length <= 15 && !vistos[d] && out.whatsapp.length < WA_MAX_NUMEROS){ vistos[d] = true; out.whatsapp.push(d); }
      });
    }
    if (typeof c.qrVersion === "string") out.qrVersion = c.qrVersion.slice(0, 64);
    if (typeof c.qrVence === "string" && /^\\d{4}-\\d{2}-\\d{2}$/.test(c.qrVence)) out.qrVence = c.qrVence;
    if (typeof c.actualizadoEn === "string") out.actualizadoEn = c.actualizadoEn.slice(0, 64);
    return out;
  }
  function pbFusionarConfig(servidor, cliente){
    var s = pbNormalizarConfig(servidor);
    var c = pbNormalizarConfig(cliente);
    if ((c.actualizadoEn || "") > (s.actualizadoEn || "")) return c;
    return s;
  }
  function pbFechaBonita(iso){
    if (!iso) return "";
    var p = String(iso).split("-");
    return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : "";
  }
  /* == fin ajustes del negocio == */

  /* Estado de los ajustes: se carga de este teléfono y se actualiza
     con lo del servidor (ver la capa con servidor al final del
     script). configSave guarda en este teléfono y marca el cambio
     para que suba al servidor; configGuardarLocal solo guarda acá
     (para cuando el cambio viene del servidor). */
  var CONFIG_KEY = "pb_config_v1";
  var configData = (function(){
    try {
      var raw = localStorage.getItem(CONFIG_KEY);
      if (raw) return pbNormalizarConfig(JSON.parse(raw));
    } catch(e){}
    return pbConfigVacia();
  })();
  function configGuardarLocal(){
    try { localStorage.setItem(CONFIG_KEY, JSON.stringify(configData)); } catch(e){}
  }
  function configSave(){
    configData.actualizadoEn = new Date().toISOString();
    configGuardarLocal();
    if (typeof pbMarcarCambio === "function") pbMarcarCambio();
  }
  /* Aplica los ajustes del negocio a la página: QR de pago (el del
     servidor si hay uno guardado, si no el oficial) y números de
     WhatsApp (ver aplicarWhatsApp). Se llama al arrancar y cada vez
     que llega una config nueva del servidor. */
  function configAplicar(){
    if (typeof qrImg !== "undefined" && qrImg){
      if (configData.qrVersion){
        qrImg.src = "/api/qr-pago?v=" + encodeURIComponent(configData.qrVersion);
      } else {
        qrImg.src = QR_OFICIAL;
      }
      qrImg.hidden = false;
      if (qrPlaceholder) qrPlaceholder.hidden = true;
      if (qrBox) qrBox.classList.add("has-qr");
    }
    if (typeof qrExpiry !== "undefined" && qrExpiry){
      if (configData.qrVersion){
        qrExpiry.textContent = configData.qrVence
          ? "QR válido hasta el " + pbFechaBonita(configData.qrVence) + " · Monto abierto: vos ponés el monto exacto de tu cuota."
          : "";
      } else {
        qrExpiry.textContent = QR_OFICIAL_TEXTO;
      }
    }
    var venceAdmin = document.getElementById("qrVenceAdmin");
    if (venceAdmin) venceAdmin.textContent = configData.qrVersion ? (configData.qrVence ? pbFechaBonita(configData.qrVence) : "sin fecha") : "01/08/2027";
    if (typeof qrExpiryInput !== "undefined" && qrExpiryInput) qrExpiryInput.value = configData.qrVence || "";
    aplicarWhatsApp();
  }

  /* ---------- WhatsApp del negocio ---------- */`,
  "bloque puro + estado de la config"
);

html = reemplazar(
  html,
  `  function waBonito(d){
    if (d.length === 11 && d.charAt(0) === "1") return "+1 " + d.slice(1,4) + " " + d.slice(4,7) + " " + d.slice(7);
    return "+" + d;
  }`,
  `  function waBonito(d){
    if (d.length === 11 && d.charAt(0) === "1") return "+1 " + d.slice(1,4) + " " + d.slice(4,7) + " " + d.slice(7);
    if (d.length === 11 && d.slice(0,3) === "591") return "+591 " + d.slice(3,6) + " " + d.slice(6);
    return "+" + d;
  }`,
  "waBonito: números de Bolivia"
);

html = reemplazar(
  html,
  `  function aplicarWhatsApp(){
    document.getElementById("waContactNum").textContent = waBonito(waDigits);
    document.getElementById("waContactLink").href = "https://wa.me/" + waDigits;`,
  `  function waPrincipal(){
    return (configData.whatsapp && configData.whatsapp.length) ? configData.whatsapp[0] : WA_OFICIAL;
  }
  function aplicarWhatsApp(){
    /* El número principal es el primero de la lista del dueño (o el
       oficial si no hay lista). Todos los botones de «avisar» y de
       envío apuntan al principal; en Contacto se ven todos. waDigits
       sigue siendo el principal, así el resto de la página no cambia. */
    waDigits = waPrincipal();
    document.getElementById("waContactNum").textContent = waBonito(waDigits);
    document.getElementById("waContactLink").href = "https://wa.me/" + waDigits;
    var waExtra = document.getElementById("waContactExtra");
    if (waExtra){
      waExtra.innerHTML = "";
      configData.whatsapp.slice(1).forEach(function(d){
        var a = document.createElement("a");
        a.href = "https://wa.me/" + d;
        a.target = "_blank";
        a.rel = "noopener";
        var b = document.createElement("strong");
        b.textContent = waBonito(d);
        a.appendChild(b);
        waExtra.appendChild(document.createTextNode(" o al "));
        waExtra.appendChild(a);
      });
    }`,
  "aplicarWhatsApp: varios números"
);

html = reemplazar(
  html,
  `    document.getElementById("waAdminActual").textContent = waBonito(waDigits);`,
  `    document.getElementById("waAdminActual").textContent = (configData.whatsapp.length ? configData.whatsapp : [WA_OFICIAL]).map(waBonito).join(", ");
    renderWaListaAdmin();`,
  "aplicarWhatsApp: lista del panel"
);

html = reemplazar(
  html,
  `  function actualizarVencimiento(){
    if (!qrObjectUrl){ qrExpiry.textContent = QR_OFICIAL_TEXTO; return; }
    var v = qrExpiryInput.value;
    if (v){
      var partes = v.split("-");
      qrExpiry.textContent = "QR válido hasta el " + partes[2] + "/" + partes[1] + "/" + partes[0] + " · Monto abierto: vos ponés el monto exacto de tu cuota.";
    } else {
      qrExpiry.textContent = "";
    }
  }`,
  `  function actualizarVencimiento(){
    if (!qrObjectUrl && !configData.qrVersion){ qrExpiry.textContent = QR_OFICIAL_TEXTO; return; }
    var v = qrExpiryInput.value;
    if (v){
      var partes = v.split("-");
      qrExpiry.textContent = "QR válido hasta el " + partes[2] + "/" + partes[1] + "/" + partes[0] + " · Monto abierto: vos ponés el monto exacto de tu cuota.";
    } else {
      qrExpiry.textContent = "";
    }
    /* La fecha queda guardada con los ajustes del negocio, pero solo
       si ya hay un QR personalizado vigente: si el QR nuevo todavía
       no se subió, la fecha se guarda cuando la subida termina. */
    if (configData.qrVersion){
      configData.qrVence = v || "";
      configSave();
    }
  }`,
  "vencimiento: guardar fecha"
);

html = reemplazar(
  html,
  `  qrFile.addEventListener("change", function(){
    var file = qrFile.files && qrFile.files[0];
    if (!file) return;
    if (!/^image\\//.test(file.type)){
      qrStatus.textContent = "Ese archivo no es una imagen. Subí la imagen del QR (PNG o JPG).";
      return;
    }
    if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = URL.createObjectURL(file);
    qrImg.src = qrObjectUrl;
    qrImg.hidden = false;
    qrPlaceholder.hidden = true;
    qrBox.classList.add("has-qr");
    qrBox.removeAttribute("role");
    actualizarVencimiento();
    qrStatus.textContent = "QR actualizado: ya se ve arriba en esta visita (" + file.name + ").";
    document.getElementById("qrAdmin").open = false;
    qrBox.scrollIntoView({behavior:"smooth", block:"center"});
  });`,
  `  /* Si el QR del servidor no se pudo cargar (se borró o el servidor
     no responde), se vuelve al QR oficial. */
  qrImg.addEventListener("error", function(){
    if (qrImg.src && qrImg.src.indexOf("/api/qr-pago") !== -1) qrImg.src = QR_OFICIAL;
  });
  /* Subir el QR nuevo al servidor: se achica antes (máx. 1200 px,
     JPEG 0.8) para que pese poco, igual que las fotos de la solicitud.
     Si la subida falla, queda la vista previa de esta visita y el
     dueño lo intenta de nuevo. */
  function subirQrPago(file){
    qrStatus.textContent = "Subiendo el QR al servidor…";
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function(){
      try {
        var max = 1200;
        var es = Math.min(1, max / Math.max(img.width || max, img.height || max));
        var cv = document.createElement("canvas");
        cv.width = Math.max(1, Math.round((img.width || max) * es));
        cv.height = Math.max(1, Math.round((img.height || max) * es));
        cv.getContext("2d").drawImage(img, 0, 0, cv.width, cv.height);
        var dataUrl = cv.toDataURL("image/jpeg", 0.8);
        URL.revokeObjectURL(url);
        fetch("/api/qr-pago", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ foto: dataUrl }) })
          .then(function(r){ if (!r.ok) throw new Error("http " + r.status); return r.json(); })
          .then(function(res){
            configData.qrVersion = String(res.version || Date.now());
            configData.qrVence = qrExpiryInput.value || configData.qrVence || "";
            configSave();
            configAplicar();
            qrStatus.textContent = "QR guardado en el servidor: ya se ve para todos.";
          })
          .catch(function(){
            qrStatus.textContent = "No se pudo guardar el QR en el servidor: se ve en esta visita, revisá la señal e intentá de nuevo.";
          });
      } catch(e){
        URL.revokeObjectURL(url);
        qrStatus.textContent = "No se pudo guardar el QR en el servidor: se ve en esta visita, intentá de nuevo.";
      }
    };
    img.onerror = function(){
      URL.revokeObjectURL(url);
      qrStatus.textContent = "Ese archivo no se pudo leer como imagen.";
    };
    img.src = url;
  }
  qrFile.addEventListener("change", function(){
    var file = qrFile.files && qrFile.files[0];
    if (!file) return;
    if (!/^image\\//.test(file.type)){
      qrStatus.textContent = "Ese archivo no es una imagen. Subí la imagen del QR (PNG o JPG).";
      return;
    }
    if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = URL.createObjectURL(file);
    qrImg.src = qrObjectUrl;
    qrImg.hidden = false;
    qrPlaceholder.hidden = true;
    qrBox.classList.add("has-qr");
    qrBox.removeAttribute("role");
    actualizarVencimiento();
    subirQrPago(file);
    qrStatus.textContent = "Subiendo el QR al servidor…";
    document.getElementById("qrAdmin").open = false;
    qrBox.scrollIntoView({behavior:"smooth", block:"center"});
  });`,
  "subida del QR al servidor"
);

html = reemplazar(
  html,
  `  document.getElementById("btnQrRemove").addEventListener("click", function(){
    if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = null;
    qrImg.src = QR_OFICIAL;
    qrImg.hidden = false;
    qrPlaceholder.hidden = true;
    qrBox.classList.add("has-qr");
    qrExpiry.textContent = QR_OFICIAL_TEXTO;
    qrFile.value = "";
    qrExpiryInput.value = "";
    qrStatus.textContent = "Se restauró el QR oficial del BCP (vence el 01/08/2027).";
  });`,
  `  document.getElementById("btnQrRemove").addEventListener("click", function(){
    if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = null;
    qrImg.src = QR_OFICIAL;
    qrImg.hidden = false;
    qrPlaceholder.hidden = true;
    qrBox.classList.add("has-qr");
    qrExpiry.textContent = QR_OFICIAL_TEXTO;
    qrFile.value = "";
    qrExpiryInput.value = "";
    /* Se borra también del servidor y de los ajustes, para que todos
       vuelvan al QR oficial. */
    try { fetch("/api/qr-pago", { method: "DELETE" }).catch(function(){}); } catch(e){}
    if (configData.qrVersion || configData.qrVence){
      configData.qrVersion = "";
      configData.qrVence = "";
      configSave();
    }
    configAplicar();
    qrStatus.textContent = "Se restauró el QR oficial del BCP (vence el 01/08/2027).";
  });`,
  "restaurar QR: borrar del servidor"
);

html = reemplazar(
  html,
  `  var waInput = document.getElementById("waInput"),
      waStatus = document.getElementById("waAdminStatus");
  document.getElementById("btnWaApply").addEventListener("click", function(){
    var d = waInput.value.replace(/\\D/g, "");
    if (d.length < 8 || d.length > 15){
      waStatus.textContent = "Ese número no se ve completo. Escribilo con código de país, ej.: +1 775 400 8337.";
      return;
    }
    waDigits = d;
    aplicarWhatsApp();
    waStatus.textContent = "WhatsApp actualizado: las solicitudes y el contacto ya apuntan al " + waBonito(d) + " en esta visita.";
  });
  document.getElementById("btnWaRestore").addEventListener("click", function(){
    waDigits = WA_OFICIAL;
    waInput.value = "";
    aplicarWhatsApp();
    waStatus.textContent = "Se restauró el WhatsApp oficial: +1 775 400 8337.";
  });
  aplicarWhatsApp();`,
  `  var waInput = document.getElementById("waInput"),
      waStatus = document.getElementById("waAdminStatus");
  /* Lista de números del panel: cada uno con su botón para quitarlo.
     Si no hay lista guardada, se muestra el número oficial (sin
     botón para quitar, porque es el de siempre). */
  function renderWaListaAdmin(){
    var lista = document.getElementById("waListaAdmin");
    if (!lista) return;
    lista.innerHTML = "";
    var numeros = configData.whatsapp.length ? configData.whatsapp : [WA_OFICIAL];
    numeros.forEach(function(d, i){
      var fila = document.createElement("div");
      fila.style.cssText = "display:flex;align-items:center;gap:10px;margin-bottom:8px";
      var txt = document.createElement("strong");
      txt.textContent = waBonito(d) + (i === 0 ? " (principal)" : "");
      fila.appendChild(txt);
      if (configData.whatsapp.length > 0){
        var q = document.createElement("button");
        q.type = "button";
        q.className = "btn btn-line";
        q.textContent = "Quitar";
        q.addEventListener("click", function(){
          configData.whatsapp = configData.whatsapp.filter(function(x){ return x !== d; });
          configSave();
          configAplicar();
          var st = document.getElementById("waAdminStatus");
          if (st) st.textContent = "Número quitado: ya no se ve en la página.";
        });
        fila.appendChild(q);
      }
      lista.appendChild(fila);
    });
  }
  document.getElementById("btnWaApply").addEventListener("click", function(){
    var d = waInput.value.replace(/\\D/g, "");
    if (!pbNumeroWhatsAppValido(d)){
      waStatus.textContent = "Ese número no se ve completo. Escribilo con código de país, ej.: +1 775 400 8337.";
      return;
    }
    if (configData.whatsapp.indexOf(d) !== -1){
      waStatus.textContent = "Ese número ya está en la lista.";
      return;
    }
    if (configData.whatsapp.length >= WA_MAX_NUMEROS){
      waStatus.textContent = "Ya hay " + WA_MAX_NUMEROS + " números, que es el máximo. Quitá uno para agregar otro.";
      return;
    }
    /* Si todavía no hay lista guardada, se parte del número oficial:
       el nuevo se agrega después y el oficial sigue primero. */
    if (configData.whatsapp.length === 0) configData.whatsapp = [WA_OFICIAL];
    configData.whatsapp.push(d);
    waInput.value = "";
    configSave();
    configAplicar();
    waStatus.textContent = "Número agregado: ya se ve en la página para todos.";
  });
  document.getElementById("btnWaRestore").addEventListener("click", function(){
    configData.whatsapp = [];
    waInput.value = "";
    configSave();
    configAplicar();
    waStatus.textContent = "Se restauró el WhatsApp oficial: +1 775 400 8337.";
  });
  configAplicar();`,
  "panel: lista de números"
);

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
