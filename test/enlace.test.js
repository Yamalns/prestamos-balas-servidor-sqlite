// test/enlace.test.js — Pruebas del enlace de aprobación (dominio).
// Requisito de Yamal: cuando la página corre en prestamosbalas.com, el
// mensaje de aprobación de WhatsApp lleva SIEMPRE
// https://prestamosbalas.com#firma-PB1-XXX (con el código dentro) y
// nunca el enlace de Muse, aunque en el teléfono haya un enlace viejo
// de Muse guardado. Fuera del dominio, el comportamiento viejo
// (enlace de Muse detectado o respaldo pegado) se mantiene.
//
// El test extrae las funciones reales de public/index.html y las corre
// con un window y un localStorage falsos.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

// Extrae desde el guardado del enlace (LINK_KEY) hasta el cierre de
// enlaceFirma, con todo lo que esas funciones necesitan.
const inicio = html.indexOf("var LINK_KEY");
const inicioFirma = html.indexOf("function enlaceFirma");
const inicioLlave = html.indexOf("{", inicioFirma);
let profundidad = 0;
let fin = inicioLlave;
for (; fin < html.length; fin++) {
  if (html[fin] === "{") profundidad++;
  else if (html[fin] === "}") {
    profundidad--;
    if (profundidad === 0) break;
  }
}
const trozo = html.slice(inicio, fin + 1);

function cargarEnlace({ host, pathname, protocol, guardado }) {
  const localStorageFalso = {
    getItem: () => guardado || "",
    setItem: () => {},
  };
  const windowFalso = {
    location: { host, pathname, protocol: protocol || "https:" },
  };
  const fabrica = new Function(
    "window",
    "localStorage",
    trozo + "\nreturn { detectarEnlacePagina, enlaceBasePagina, enlaceFirma, DOMINIO_OFICIAL };"
  );
  return fabrica(windowFalso, localStorageFalso);
}

test("en prestamosbalas.com el enlace detectado es el dominio, sin barra", () => {
  const f = cargarEnlace({ host: "prestamosbalas.com", pathname: "/" });
  assert.equal(f.detectarEnlacePagina(), "https://prestamosbalas.com");
});

test("en www.prestamosbalas.com también es el dominio", () => {
  const f = cargarEnlace({ host: "www.prestamosbalas.com", pathname: "/" });
  assert.equal(f.detectarEnlacePagina(), "https://prestamosbalas.com");
});

test("en el dominio, un enlace viejo de Muse guardado NO tapa al dominio", () => {
  const f = cargarEnlace({
    host: "prestamosbalas.com",
    pathname: "/",
    guardado:
      "https://muse.ai/s/prestamos-balas-pagina-web-kxz6uxmxo0lax04/T3vPSAl_inYwJDAsKN3JralB2egmnqwBM8tt-Z5N9MA",
  });
  assert.equal(f.enlaceBasePagina(), "https://prestamosbalas.com");
});

test("en el dominio, el enlace de firma lleva el código dentro", () => {
  const f = cargarEnlace({ host: "prestamosbalas.com", pathname: "/" });
  const link = f.enlaceFirma("PB1-006", null);
  assert.ok(link.indexOf("https://prestamosbalas.com#firma-PB1-006") === 0, link);
  assert.ok(link.indexOf("muse.ai") === -1, link);
});

test("fuera del dominio, el enlace de Muse detectado se mantiene", () => {
  const f = cargarEnlace({
    host: "muse.ai",
    pathname: "/s/prestamos-balas-pagina-web-kxz6uxmxo0lax04/T3vPSAl_inYwJDAsKN3JralB2egmnqwBM8tt-Z5N9MA",
  });
  assert.equal(
    f.detectarEnlacePagina(),
    "https://muse.ai/s/prestamos-balas-pagina-web-kxz6uxmxo0lax04"
  );
});

test("fuera del dominio, el respaldo pegado sigue mandando", () => {
  const f = cargarEnlace({
    host: "muse.ai",
    pathname: "/s/prestamos-balas-pagina-web-kxz6uxmxo0lax04/T3vPSAl",
    guardado: "https://ejemplo.com/pagina",
  });
  assert.equal(f.enlaceBasePagina(), "https://ejemplo.com/pagina");
});

test("en local (pruebas en la computadora) el enlace es el local", () => {
  const f = cargarEnlace({ host: "localhost:3000", pathname: "/", protocol: "http:" });
  assert.equal(f.detectarEnlacePagina(), "http://localhost:3000/");
});
