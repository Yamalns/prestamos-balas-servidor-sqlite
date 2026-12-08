// db.js — Datos compartidos de Préstamos Balas (SQLite).
//
// Misma idea que la versión con PostgreSQL, pero la base es un
// archivo SQLite dentro del mismo servicio web: un solo servicio
// prendido, así el uso cabe en los $5 del plan Hobby de Railway.
// El archivo vive en un volumen de Railway (/data) para que los
// datos sobrevivan reinicios y redespliegues (ver README).
//
// El estado es un solo documento con cinco colecciones, iguales a las
// que la página guardaba en localStorage:
//
//   codigos:       { "PB1-001": { n, ci, m, p, nv, f, g, db, dc, dt, dq,
//                                 ti, tc, sol, emitido, estado,
//                                 firmado }, ... }
//   firmas:        { "PB1-001": "2026-12-03", ... }  (fecha de aceptación)
//   firmasEventos: { "PB1-001": { nombre, fecha, hora }, ... }
//                  Evento de firma para el aviso solo del dueño
//                  (sección «Firmas»): cuándo firmó cada cliente.
//                  Un código solo firma una vez: el primer evento
//                  queda. Se fusiona quedando el más antiguo.
//   comprobantes:  { items: [ { id, nombre, ci, codigo, cuota, monto,
//                               fecha, saldo, hash, huella, thumb,
//                               estado, avisado, presentadoEl, num,
//                               revisadoEl }, ... ] }
//   historial:     { clientes: { "<carnet solo dígitos>": { nombre, carnet,
//                               plan, pagos: [ { id, cuota, venc, pago,
//                               monto } ] } } }
//   config:        { whatsapp: ["17754008337", ...], qrVersion: "",
//                    qrVence: "", actualizadoEn: "" }
//                    Ajustes del negocio que el dueño cambia desde el
//                    panel: los números de WhatsApp (todos se ven en la
//                    página, el primero es el principal) y la versión
//                    del QR de pago guardado en el servidor
//                    (/api/qr-pago). Lista vacía y qrVersion vacío =
//                    los valores oficiales de la página. Solo el dueño
//                    los cambia; la fusión se queda con el más reciente
//                    según actualizadoEn, así un aparato con la config
//                    vieja no tapa la nueva.
//
// Todo el estado vive en una sola fila (id = 1) de la tabla pb_estado
// (archivo SQLite, columna datos como JSON en texto), con un número
// de versión que sube en cada escritura. La fusión
// (fusionarEstado) es una función pura: une el estado del servidor con
// el que manda un teléfono o computadora, sin perder ningún registro.
// Las escrituras se hacen dentro de una transacción con bloqueo de la
// fila, así dos aparatos no se pisan aunque escriban a la vez.

function estadoVacio() {
  return {
    codigos: {},
    firmas: {},
    firmasEventos: {},
    comprobantes: { items: [] },
    historial: { clientes: {} },
    config: configVacio(),
  };
}

// Eventos de firma (aviso solo para el dueño, decisión 2026-12-08).
// Forma: { "PB1-001": { nombre, fecha: "AAAA-MM-DD", hora: "HH:MM" } }.
// La hora puede venir vacía en eventos completados desde firmas viejas.
function eventoFirmaValido(ev) {
  if (!esObjeto(ev)) return false;
  if (typeof ev.nombre !== "string") return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ev.fecha || ""))) return false;
  if (ev.hora !== "" && !/^\d{2}:\d{2}$/.test(String(ev.hora || ""))) {
    return false;
  }
  return true;
}

function normalizarFirmasEventos(f) {
  const out = {};
  if (!esObjeto(f)) return out;
  Object.keys(f).forEach((codigo) => {
    if (!/^PB1-\d+$/.test(codigo)) return;
    const ev = f[codigo];
    if (eventoFirmaValido(ev)) {
      out[codigo] = {
        nombre: String(ev.nombre || ""),
        fecha: String(ev.fecha),
        hora: String(ev.hora || ""),
      };
    }
  });
  return out;
}

function claveEventoFirma(ev) {
  // Para comparar dos eventos del mismo código: fecha y hora, con la
  // hora vacía valiendo como la más tardía (un evento sin hora es un
  // completado desde una firma vieja).
  return String(ev.fecha || "") + " " + String(ev.hora || "99:99");
}

// Un código solo firma una vez: el evento más antiguo es el primero
// real; en empate gana el del servidor.
function fusionarFirmasEventos(servidor, cliente) {
  const out = {};
  Object.keys(servidor).forEach((k) => {
    out[k] = servidor[k];
  });
  Object.keys(cliente).forEach((codigo) => {
    if (!out[codigo]) {
      out[codigo] = cliente[codigo];
    } else if (cliente[codigo] && out[codigo]) {
      if (claveEventoFirma(cliente[codigo]) < claveEventoFirma(out[codigo])) {
        out[codigo] = cliente[codigo];
      }
    }
  });
  return out;
}

// Ajustes del negocio (QR de pago y WhatsApp). La página tiene una
// copia idéntica de estas tres funciones puras en su bloque de
// «ajustes del negocio»: si cambia la forma, hay que cambiar las dos
// (ver test/ajustes-negocio.test.js, que las compara).
const WA_MAX_NUMEROS = 5;

function configVacio() {
  return { whatsapp: [], qrVersion: "", qrVence: "", actualizadoEn: "" };
}

function normalizarConfig(c) {
  const out = configVacio();
  if (!esObjeto(c)) return out;
  if (Array.isArray(c.whatsapp)) {
    const vistos = {};
    c.whatsapp.forEach(function (n) {
      const d = String(n || "").replace(/\D/g, "");
      if (
        d.length >= 8 &&
        d.length <= 15 &&
        !vistos[d] &&
        out.whatsapp.length < WA_MAX_NUMEROS
      ) {
        vistos[d] = true;
        out.whatsapp.push(d);
      }
    });
  }
  if (typeof c.qrVersion === "string") {
    out.qrVersion = c.qrVersion.slice(0, 64);
  }
  if (
    typeof c.qrVence === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(c.qrVence)
  ) {
    out.qrVence = c.qrVence;
  }
  if (typeof c.actualizadoEn === "string") {
    out.actualizadoEn = c.actualizadoEn.slice(0, 64);
  }
  return out;
}

// Gana la config más reciente según actualizadoEn; en empate (o sin
// fecha en ninguna de las dos) gana la del servidor.
function fusionarConfig(servidor, cliente) {
  const s = normalizarConfig(servidor);
  const c = normalizarConfig(cliente);
  if ((c.actualizadoEn || "") > (s.actualizadoEn || "")) return c;
  return s;
}

function esObjeto(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// Devuelve una copia limpia del estado, con las cinco colecciones en
// su forma correcta. Lo que venga roto o con otra forma se descarta
// (esa colección queda como la tenía el servidor).
function normalizarEstado(e) {
  const out = estadoVacio();
  if (!esObjeto(e)) return out;
  if (esObjeto(e.codigos)) out.codigos = e.codigos;
  if (esObjeto(e.firmas)) out.firmas = e.firmas;
  out.firmasEventos = normalizarFirmasEventos(e.firmasEventos);
  if (esObjeto(e.comprobantes) && Array.isArray(e.comprobantes.items)) {
    out.comprobantes = { items: e.comprobantes.items };
  }
  if (esObjeto(e.historial) && esObjeto(e.historial.clientes)) {
    out.historial = { clientes: e.historial.clientes };
  }
  out.config = normalizarConfig(e.config);
  return out;
}

// Prioridad del estado de un código: firmado y anulado son definitivos,
// emitido es el estado inicial. Sirve para resolver qué registro gana
// cuando el mismo código existe en los dos lados con datos distintos.
function prioridadEstado(estado) {
  if (estado === "firmado") return 3;
  if (estado === "anulado") return 2;
  return 1; // "emitido" o cualquier otro valor
}

function siguienteCodigoLibre(codigos) {
  let max = 0;
  Object.keys(codigos).forEach((k) => {
    const m = k.match(/^PB1-(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  let n = max + 1;
  while (codigos["PB1-" + String(n).padStart(3, "0")]) n++;
  return "PB1-" + String(n).padStart(3, "0");
}

function mismoPrestamo(a, b) {
  if (!esObjeto(a) || !esObjeto(b)) return false;
  return (
    String(a.n || "") === String(b.n || "") &&
    String(a.ci || "").replace(/\D/g, "") ===
      String(b.ci || "").replace(/\D/g, "") &&
    Number(a.m) === Number(b.m) &&
    Number(a.p) === Number(b.p) &&
    String(a.nv || "") === String(b.nv || "")
  );
}

function fusionarCodigos(servidor, cliente) {
  const out = {};
  const renombrados = {};
  Object.keys(servidor).forEach((k) => {
    out[k] = servidor[k];
  });
  Object.keys(cliente).forEach((codigo) => {
    const regC = cliente[codigo];
    if (!esObjeto(regC)) return;
    if (!out[codigo]) {
      out[codigo] = regC;
      return;
    }
    const regS = out[codigo];
    if (mismoPrestamo(regS, regC)) {
      // Mismo préstamo: se queda el estado más avanzado y la fecha de
      // firma más antigua (un código solo se firma una vez).
      const merged = Object.assign({}, regS, regC);
      merged.estado =
        prioridadEstado(regS.estado) >= prioridadEstado(regC.estado)
          ? regS.estado
          : regC.estado;
      if (regS.firmado && regC.firmado) {
        merged.firmado = regS.firmado <= regC.firmado ? regS.firmado : regC.firmado;
      } else {
        merged.firmado = regS.firmado || regC.firmado || "";
      }
      out[codigo] = merged;
      return;
    }
    // Préstamos distintos con el mismo código (dos aprobaciones casi
    // simultáneas desde dos aparatos): el del servidor se queda con el
    // código y el del cliente se guarda con el siguiente código libre.
    // Nunca se tira un préstamo.
    const nuevo = siguienteCodigoLibre(out);
    out[nuevo] = regC;
    renombrados[codigo] = nuevo;
  });
  return { codigos: out, renombrados };
}

function fusionarFirmas(servidor, cliente) {
  const out = {};
  Object.keys(servidor).forEach((k) => {
    out[k] = servidor[k];
  });
  Object.keys(cliente).forEach((codigo) => {
    if (!out[codigo]) {
      out[codigo] = cliente[codigo];
    } else if (cliente[codigo] && out[codigo]) {
      // La fecha más antigua es la primera aceptación real.
      out[codigo] =
        String(cliente[codigo]) < String(out[codigo])
          ? cliente[codigo]
          : out[codigo];
    }
  });
  return out;
}

function prioridadComprobante(estado) {
  if (estado === "aprobado" || estado === "rechazado") return 2;
  return 1; // "pendiente"
}

function claveComprobante(it) {
  if (it.hash) return "hash:" + it.hash;
  if (it.huella) return "huella:" + it.huella;
  return "id:" + it.id;
}

function fusionarComprobantes(servidor, cliente) {
  const porClave = {};
  const orden = [];
  function meter(it) {
    if (!esObjeto(it) || !it.id) return;
    const clave = claveComprobante(it);
    if (!porClave[clave]) {
      porClave[clave] = it;
      orden.push(clave);
      return;
    }
    const viejo = porClave[clave];
    // Gana el estado más avanzado (aprobado/rechazado sobre pendiente);
    // en empate gana el del servidor, pero se conserva la miniatura
    // si el servidor no la tiene y el cliente sí.
    const pViejo = prioridadComprobante(viejo.estado);
    const pNuevo = prioridadComprobante(it.estado);
    let elegido = viejo;
    if (pNuevo > pViejo) elegido = it;
    if (!elegido.thumb && it.thumb) {
      elegido = Object.assign({}, elegido, { thumb: it.thumb });
    }
    porClave[clave] = elegido;
  }
  (servidor.items || []).forEach(meter);
  (cliente.items || []).forEach(meter);
  return { items: orden.map((c) => porClave[c]) };
}

function fusionarHistorial(servidor, cliente) {
  const out = {};
  Object.keys(servidor).forEach((k) => {
    out[k] = servidor[k];
  });
  Object.keys(cliente).forEach((carnet) => {
    const cliC = cliente[carnet];
    if (!esObjeto(cliC)) return;
    if (!out[carnet]) {
      out[carnet] = cliC;
      return;
    }
    const cliS = out[carnet];
    const pagosPorId = {};
    (cliS.pagos || []).forEach((pg) => {
      if (pg && pg.id) pagosPorId[pg.id] = pg;
    });
    (cliC.pagos || []).forEach((pg) => {
      if (pg && pg.id && !pagosPorId[pg.id]) pagosPorId[pg.id] = pg;
    });
    out[carnet] = {
      nombre: cliS.nombre || cliC.nombre || "",
      carnet: cliS.carnet || cliC.carnet || carnet,
      plan: cliS.plan || cliC.plan || null,
      pagos: Object.keys(pagosPorId).map((id) => pagosPorId[id]),
    };
  });
  return { clientes: out };
}

// Une el estado del servidor con el que manda un aparato. No pierde
// registros: los códigos, firmas, comprobantes y pagos de ambos lados
// quedan. Devuelve { estado, renombrados }.
function fusionarEstado(servidor, cliente) {
  const s = normalizarEstado(servidor);
  const c = normalizarEstado(cliente);
  const cod = fusionarCodigos(s.codigos, c.codigos);
  return {
    estado: {
      codigos: cod.codigos,
      firmas: fusionarFirmas(s.firmas, c.firmas),
      firmasEventos: fusionarFirmasEventos(s.firmasEventos, c.firmasEventos),
      comprobantes: fusionarComprobantes(s.comprobantes, c.comprobantes),
      historial: fusionarHistorial(s.historial.clientes, c.historial.clientes),
      config: fusionarConfig(s.config, c.config),
    },
    renombrados: cod.renombrados,
  };
}

// --- Persistencia en SQLite (node:sqlite, incluido en Node 22.5+) ----
// El estado sigue siendo un solo documento JSON en una sola fila
// (id = 1) de la tabla pb_estado. La base es un archivo:
//   local:   datos/prestamos-balas.db (se crea solo)
//   Railway: /data/prestamos-balas.db (volumen, ver README)
// node:sqlite es síncrono: cada llamada corre entera antes de que el
// servidor atienda otra cosa, así la lectura-fusión-escritura es
// atómica aunque dos aparatos escriban a la vez. Además se envuelve
// en BEGIN IMMEDIATE/COMMIT por seguridad.

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const ESQUEMA_SQL = `
CREATE TABLE IF NOT EXISTS pb_estado (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  datos TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);
`;

function crearBase(rutaArchivo) {
  if (!rutaArchivo) return null;
  fs.mkdirSync(path.dirname(rutaArchivo), { recursive: true });
  const db = new DatabaseSync(rutaArchivo);
  // WAL: los lectores no bloquean al escritor y los archivos -wal/-shm
  // quedan junto a la base, dentro del mismo volumen. synchronous FULL:
  // cada escritura llega al disco antes de contestar (con las pocas
  // escrituras de este negocio no se nota en velocidad).
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA synchronous = FULL");
  db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

async function iniciarEsquema(base) {
  base.exec(ESQUEMA_SQL);
  base
    .prepare(
      "INSERT OR IGNORE INTO pb_estado (id, datos, version) VALUES (1, ?, 0)"
    )
    .run(JSON.stringify(estadoVacio()));
}

function leerFila(base) {
  const fila = base
    .prepare("SELECT datos, version FROM pb_estado WHERE id = 1")
    .get();
  if (!fila) return { estado: estadoVacio(), version: 0 };
  let datos = fila.datos;
  if (typeof datos === "string") {
    try {
      datos = JSON.parse(datos);
    } catch (e) {
      datos = null;
    }
  }
  return { estado: normalizarEstado(datos), version: fila.version || 0 };
}

async function cargarEstado(base) {
  return leerFila(base);
}

function probarBase(base) {
  base.prepare("SELECT 1 AS ok").get();
  return true;
}

// Guarda el estado que manda un aparato, fusionándolo con el del
// servidor dentro de una transacción, así dos escrituras a la vez no
// se pisan.
async function guardarEstado(base, estadoCliente) {
  base.exec("BEGIN IMMEDIATE");
  try {
    const actual = leerFila(base);
    const { estado, renombrados } = fusionarEstado(
      actual.estado,
      estadoCliente
    );
    const nuevaVersion = actual.version + 1;
    base
      .prepare(
        "INSERT INTO pb_estado (id, datos, version, actualizado_en) " +
          "VALUES (1, ?, ?, strftime('%Y-%m-%d %H:%M:%f', 'now')) " +
          "ON CONFLICT(id) DO UPDATE SET datos = excluded.datos, " +
          "version = excluded.version, " +
          "actualizado_en = strftime('%Y-%m-%d %H:%M:%f', 'now')"
      )
      .run(JSON.stringify(estado), nuevaVersion);
    base.exec("COMMIT");
    return { estado, version: nuevaVersion, renombrados };
  } catch (e) {
    try {
      base.exec("ROLLBACK");
    } catch (_) {}
    throw e;
  }
}

function cerrarBase(base) {
  if (base) base.close();
}

module.exports = {
  ESQUEMA_SQL,
  estadoVacio,
  normalizarEstado,
  fusionarEstado,
  normalizarFirmasEventos,
  fusionarFirmasEventos,
  configVacio,
  normalizarConfig,
  fusionarConfig,
  WA_MAX_NUMEROS,
  crearBase,
  iniciarEsquema,
  cargarEstado,
  guardarEstado,
  probarBase,
  cerrarBase,
};
