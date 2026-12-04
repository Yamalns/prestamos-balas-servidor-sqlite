// server.js — Servidor de la página de Préstamos Balas (SQLite).
//
// Sirve la misma página de siempre (public/index.html) y guarda sus
// datos en un archivo SQLite dentro del mismo servicio, para que el
// teléfono y la computadora vean lo mismo: códigos de aprobación,
// firmas, comprobantes e historial. Un solo servicio prendido, sin
// base separada: así el uso cabe en los $5 del plan Hobby de Railway.
//
// Variables de entorno:
//   PORT         Puerto donde escucha (Railway lo pone solo).
//   SQLITE_PATH  Dónde vive el archivo de la base. En local se usa
//                datos/prestamos-balas.db (se crea solo). En Railway
//                es la ruta del volumen, por ejemplo
//                /data/prestamos-balas.db (ver README: sin volumen,
//                los datos se pierden al redesplegar).
//
// Si no se puede abrir la base, el servidor igual sirve la página y
// la API contesta que la base no está disponible: la página sigue
// funcionando en modo local, como la versión estática de antes.

const express = require("express");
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

function crearApp(base) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: LIMITE_CUERPO }));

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

  // Estado completo (códigos, firmas, comprobantes, historial) con su
  // número de versión. La página lo pide al arrancar y cada 30 segundos
  // para ver si algo cambió en otro aparato.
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
        comprobantes: body.comprobantes || { items: [] },
        historial: body.historial || { clientes: {} },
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
  const app = crearApp(base);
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
