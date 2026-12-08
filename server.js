// server.js — Servidor de la página de Préstamos Balas (SQLite).
//
// Sirve la misma página de siempre (public/index.html) y guarda sus
// datos en un archivo SQLite dentro del mismo servicio, para que el
// teléfono y la computadora vean lo mismo: códigos de aprobación,
// firmas, eventos de firma (aviso solo del dueño), comprobantes e
// historial. Un solo servicio prendido, sin
// base separada: así el uso cabe en los $5 del plan Hobby de Railway.
//
// Variables de entorno:
//   PORT         Puerto donde escucha (Railway lo pone solo).
//   SQLITE_PATH  Dónde vive el archivo de la base. En local se usa
//                datos/prestamos-balas.db (se crea solo). En Railway
//                es la ruta del volumen, por ejemplo
//                /data/prestamos-balas.db (ver README: sin volumen,
//                los datos se pierden al redesplegar).
//   FOTOS_DIR    Dónde se guardan las fotos de las solicitudes
//                (carnet, foto actual, QR de depósito). Si no se pone,
//                se usa la carpeta "fotos" junto a la base, así en
//                Railway quedan dentro del volumen /data y sobreviven
//                redespliegues igual que la base.
//
// Fotos de la solicitud: el cliente las sube desde el formulario y el
// dueño las ve en la página (Aprobación e Historial), sin depender de
// que el cliente las adjunte a mano en WhatsApp: el botón de WhatsApp
// solo manda texto y no puede llevar adjuntos. Mismo modelo de
// confianza que el resto de la API: no hay clave; cualquiera que
// adivine un código de solicitud (SOL-XXXXXX) puede ver esas fotos.
//
// Si no se puede abrir la base, el servidor igual sirve la página y
// la API contesta que la base no está disponible: la página sigue
// funcionando en modo local, como la versión estática de antes.

const express = require("express");
const fs = require("node:fs");
const path = require("path");
const {
  crearBase,
  iniciarEsquema,
  cargarEstado,
  guardarEstado,
  probarBase,
  cerrarBase,
  estadoVacio,
} = require("./db");

const LIMITE_CUERPO = "10mb"; // las fotos de comprobantes viajan en miniatura

// Fotos de la solicitud: un código SOL-XXXXXX por solicitud, un archivo
// por rol (si el cliente vuelve a subir el mismo rol, se reemplaza).
// El id y el rol se validan con lista cerrada, así la ruta nunca se
// puede escapar de la carpeta de fotos (sin barras ni puntos).
const ROLES_FOTO = [
  "carnet-frente",
  "carnet-reverso",
  "foto-actual",
  "qr-deposito",
  "garante-carnet-frente",
  "garante-carnet-reverso",
  "garante-foto",
];
const RE_SOL_ID = /^SOL-[A-Z0-9]{6}$/;
const MAX_FOTO_BYTES = 3 * 1024 * 1024; // 3 MB por foto
const EXT_POR_MIME = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
// El QR de pago del dueño también acepta GIF (la foto del QR puede
// venir como captura en ese formato).
const EXT_QR_PAGO = Object.assign({ "image/gif": ".gif" }, EXT_POR_MIME);
const EXTS_QR_PAGO = [".jpg", ".png", ".webp", ".gif"];
const ORDEN_ROLES = {};
ROLES_FOTO.forEach(function (r, i) {
  ORDEN_ROLES[r] = i;
});

// Límite simple contra abusos: 120 pedidos por minuto por IP en la API.
// El uso normal (Yamal y sus clientes) queda muy por debajo.
function limitadorPorMinuto(maxPorMinuto) {
  const registros = new Map();
  setInterval(() => registros.clear(), 60 * 1000).unref();
  return (req, res, next) => {
    const ip = req.ip || "desconocida";
    const n = (registros.get(ip) || 0) + 1;
    registros.set(ip, n);
    if (n > maxPorMinuto) {
      return res
        .status(429)
        .json({ ok: false, error: "Demasiados pedidos, probá en un minuto." });
    }
    next();
  };
}

function crearApp(base, opts) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: LIMITE_CUERPO }));

  // Carpeta de fotos: la variable de entorno manda; si no, la que se
  // pasa al crear la app (junto a la base); si no, datos/fotos local.
  const fotosDir =
    process.env.FOTOS_DIR ||
    (opts && opts.fotosDir) ||
    path.join(__dirname, "datos", "fotos");

  // QR de pago del dueño: un solo archivo vigente en la carpeta
  // "qr-pago" junto a la base (en Railway, dentro del volumen /data,
  // así sobrevive redespliegues igual que la base y las fotos). El
  // nombre del archivo es fijo; la versión que devuelve el POST es la
  // que la página guarda en config.qrVersion para que todos los
  // aparatos sepan que hay un QR nuevo.
  const qrPagoDir = path.join(path.dirname(fotosDir), "qr-pago");

  const api = express.Router();
  api.use(limitadorPorMinuto(120));

  // Salud: sirve para el chequeo de Railway y para saber si la base
  // está conectada.
  api.get("/salud", async (req, res) => {
    if (!base) return res.json({ ok: true, base: false });
    try {
      probarBase(base);
      res.json({ ok: true, base: true });
    } catch (e) {
      res.json({ ok: true, base: false });
    }
  });

  // Estado completo (códigos, firmas, eventos de firma, comprobantes,
  // historial) con su número de versión. La página lo pide al arrancar
  // y cada 30 segundos para ver si algo cambió en otro aparato.
  api.get("/estado", async (req, res) => {
    if (!base) {
      return res
        .status(503)
        .json({ ok: false, error: "Base de datos no disponible." });
    }
    try {
      const { estado, version } = await cargarEstado(base);
      res.json(Object.assign({ ok: true, version }, estado));
    } catch (e) {
      console.error("GET /api/estado:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo leer el estado." });
    }
  });

  // La página manda su estado completo cada vez que algo cambia
  // (aprobación, firma, comprobante, pago). El servidor lo fusiona con
  // el que ya tiene y devuelve el estado ya unido, que es la verdad
  // para todos los aparatos.
  api.post("/estado", async (req, res) => {
    if (!base) {
      return res
        .status(503)
        .json({ ok: false, error: "Base de datos no disponible." });
    }
    try {
      const body = req.body || {};
      const cliente = {
        codigos: body.codigos || {},
        firmas: body.firmas || {},
        firmasEventos: body.firmasEventos || {},
        comprobantes: body.comprobantes || { items: [] },
        historial: body.historial || { clientes: {} },
        config: body.config || {},
      };
      const { estado, version, renombrados } = await guardarEstado(
        base,
        cliente
      );
      res.json(Object.assign({ ok: true, version, renombrados }, estado));
    } catch (e) {
      console.error("POST /api/estado:", e.message);
      res
        .status(500)
        .json({ ok: false, error: "No se pudo guardar el estado." });
    }
  });

  app.use("/api", api);

  // --- Fotos de la solicitud -------------------------------------------
  // POST /api/foto { id: "SOL-XXXXXX", rol: "carnet-frente",
  //                   foto: "data:image/jpeg;base64,..." }
  // La página achica la foto antes de mandarla (máx. 1200 px, JPEG
  // 0.8), así lo que llega es chico. Sin clave, como el resto de la
  // API. El archivo queda en <fotosDir>/<id>/<rol>.jpg|png|webp.
  api.post("/foto", async (req, res) => {
    try {
      const body = req.body || {};
      const id = String(body.id || "").toUpperCase();
      const rol = String(body.rol || "");
      if (!RE_SOL_ID.test(id)) {
        return res
          .status(400)
          .json({ ok: false, error: "Código de solicitud inválido." });
      }
      if (ROLES_FOTO.indexOf(rol) === -1) {
        return res
          .status(400)
          .json({ ok: false, error: "Tipo de foto inválido." });
      }
      const foto = String(body.foto || "");
      const m = foto.match(
        /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/
      );
      if (!m) {
        return res.status(400).json({
          ok: false,
          error: "La foto tiene que ser una imagen JPG, PNG o WebP en base64.",
        });
      }
      const buf = Buffer.from(m[2], "base64");
      if (!buf.length || buf.length > MAX_FOTO_BYTES) {
        return res.status(413).json({
          ok: false,
          error: "La foto es demasiado grande (máximo 3 MB).",
        });
      }
      const ext = EXT_POR_MIME[m[1]];
      const carpeta = path.join(fotosDir, id);
      fs.mkdirSync(carpeta, { recursive: true });
      // Si el mismo rol se subió antes con otra extensión, se borra el
      // archivo viejo: cada rol tiene un solo archivo vigente.
      Object.values(EXT_POR_MIME).forEach(function (otra) {
        if (otra === ext) return;
        try {
          fs.unlinkSync(path.join(carpeta, rol + otra));
        } catch (_) {}
      });
      fs.writeFileSync(path.join(carpeta, rol + ext), buf);
      res.json({ ok: true, id, rol, url: "/api/foto/" + id + "/" + rol });
    } catch (e) {
      console.error("POST /api/foto:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar la foto." });
    }
  });

  // GET /api/fotos/:id — lista las fotos de una solicitud
  // ({ ok, id, fotos: [{ rol, url }] }). Si la solicitud no tiene
  // fotos todavía, la lista viene vacía (no es un error).
  api.get("/fotos/:id", async (req, res) => {
    const id = String(req.params.id || "").toUpperCase();
    if (!RE_SOL_ID.test(id)) {
      return res
        .status(400)
        .json({ ok: false, error: "Código de solicitud inválido." });
    }
    let archivos = [];
    try {
      archivos = fs.readdirSync(path.join(fotosDir, id));
    } catch (_) {
      archivos = [];
    }
    const fotos = archivos
      .map(function (nombre) {
        const m = nombre.match(/^([a-z-]+)\.(jpg|png|webp)$/);
        if (!m || ROLES_FOTO.indexOf(m[1]) === -1) return null;
        return { rol: m[1], url: "/api/foto/" + id + "/" + m[1] };
      })
      .filter(Boolean)
      .sort(function (a, b) {
        return ORDEN_ROLES[a.rol] - ORDEN_ROLES[b.rol];
      });
    res.json({ ok: true, id, fotos });
  });

  // GET /api/foto/:id/:rol — sirve el archivo de una foto.
  api.get("/foto/:id/:rol", async (req, res) => {
    const id = String(req.params.id || "").toUpperCase();
    const rol = String(req.params.rol || "");
    if (!RE_SOL_ID.test(id) || ROLES_FOTO.indexOf(rol) === -1) {
      return res.status(404).json({ ok: false, error: "Foto no encontrada." });
    }
    const carpeta = path.join(fotosDir, id);
    const exts = [".jpg", ".png", ".webp"];
    for (let i = 0; i < exts.length; i++) {
      const ruta = path.join(carpeta, rol + exts[i]);
      if (fs.existsSync(ruta)) {
        res.setHeader(
          "Content-Type",
          "image/" + (exts[i] === ".jpg" ? "jpeg" : exts[i].slice(1))
        );
        res.setHeader("Cache-Control", "no-cache");
        return res.sendFile(ruta);
      }
    }
    res.status(404).json({ ok: false, error: "Foto no encontrada." });
  });

  // --- QR de pago del dueño -------------------------------------------
  // POST /api/qr-pago { foto: "data:image/jpeg;base64,..." }
  // El dueño sube el QR nuevo desde el panel; el archivo queda en
  // <qrPagoDir>/qr-pago.jpg|png|webp|gif (un solo archivo vigente) y
  // la respuesta trae la versión que la página guarda en
  // config.qrVersion. Sin clave, como el resto de la API: el QR es
  // público en la página de todos modos. No necesita la base.
  api.post("/qr-pago", async (req, res) => {
    try {
      const foto = String((req.body || {}).foto || "");
      const m = foto.match(
        /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/
      );
      if (!m) {
        return res.status(400).json({
          ok: false,
          error: "El QR tiene que ser una imagen JPG, PNG, WebP o GIF en base64.",
        });
      }
      const buf = Buffer.from(m[2], "base64");
      if (!buf.length || buf.length > MAX_FOTO_BYTES) {
        return res.status(413).json({
          ok: false,
          error: "La imagen es demasiado grande (máximo 3 MB).",
        });
      }
      const ext = EXT_QR_PAGO[m[1]];
      fs.mkdirSync(qrPagoDir, { recursive: true });
      EXTS_QR_PAGO.forEach(function (otra) {
        if (otra === ext) return;
        try {
          fs.unlinkSync(path.join(qrPagoDir, "qr-pago" + otra));
        } catch (_) {}
      });
      fs.writeFileSync(path.join(qrPagoDir, "qr-pago" + ext), buf);
      res.json({
        ok: true,
        url: "/api/qr-pago",
        version: String(Date.now()),
      });
    } catch (e) {
      console.error("POST /api/qr-pago:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar el QR." });
    }
  });

  // GET /api/qr-pago — sirve el QR vigente del dueño. Si no hay
  // ninguno subido, 404 y la página muestra el QR oficial.
  api.get("/qr-pago", async (req, res) => {
    for (let i = 0; i < EXTS_QR_PAGO.length; i++) {
      const ruta = path.join(qrPagoDir, "qr-pago" + EXTS_QR_PAGO[i]);
      if (fs.existsSync(ruta)) {
        res.setHeader(
          "Content-Type",
          "image/" +
            (EXTS_QR_PAGO[i] === ".jpg"
              ? "jpeg"
              : EXTS_QR_PAGO[i].slice(1))
        );
        res.setHeader("Cache-Control", "no-cache");
        return res.sendFile(ruta);
      }
    }
    res.status(404).json({ ok: false, error: "No hay QR guardado." });
  });

  // DELETE /api/qr-pago — quita el QR guardado (el dueño tocó
  // «Restaurar QR oficial»): la página vuelve al QR oficial.
  api.delete("/qr-pago", async (req, res) => {
    EXTS_QR_PAGO.forEach(function (ext) {
      try {
        fs.unlinkSync(path.join(qrPagoDir, "qr-pago" + ext));
      } catch (_) {}
    });
    res.json({ ok: true });
  });

  // La página: un solo archivo, con todo adentro (estilos, imágenes y
  // lógica). Se sirve en la raíz del dominio.
  const publico = path.join(__dirname, "public");
  app.use(
    express.static(publico, {
      maxAge: "1h",
      setHeaders: (res, ruta) => {
        if (ruta.endsWith("index.html")) {
          // La página siempre fresca: cada despliegue se ve al instante.
          res.setHeader("Cache-Control", "no-cache");
        }
      },
    })
  );
  app.get("/", (req, res) => {
    res.sendFile(path.join(publico, "index.html"));
  });

  app.use((req, res) => {
    res.status(404).json({ ok: false, error: "No existe." });
  });

  app.use((err, req, res, next) => {
    if (err && err.type === "entity.too.large") {
      return res
        .status(413)
        .json({ ok: false, error: "El pedido es demasiado grande." });
    }
    console.error(err);
    res.status(500).json({ ok: false, error: "Error del servidor." });
  });

  return app;
}

async function main() {
  const puerto = parseInt(process.env.PORT || "3000", 10);
  const rutaBase =
    process.env.SQLITE_PATH ||
    path.join(__dirname, "datos", "prestamos-balas.db");
  let base = null;
  try {
    base = crearBase(rutaBase);
    await iniciarEsquema(base);
    console.log("Base SQLite lista en: " + rutaBase);
  } catch (e) {
    console.error(
      "No se pudo preparar la base SQLite, se sigue sin ella:",
      e.message
    );
    if (base) {
      try {
        cerrarBase(base);
      } catch (_) {}
    }
    base = null;
  }
  // Las fotos de las solicitudes van en la carpeta "fotos" junto a la
  // base: en Railway es /data/fotos, dentro del mismo volumen, así
  // sobreviven reinicios y redespliegues igual que la base.
  const fotosDir = path.join(path.dirname(rutaBase), "fotos");
  const app = crearApp(base, { fotosDir });
  console.log("Fotos de solicitudes en: " + fotosDir);
  app.listen(puerto, () => {
    console.log("Préstamos Balas escuchando en el puerto " + puerto);
  });
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}

module.exports = { crearApp, estadoVacio };
