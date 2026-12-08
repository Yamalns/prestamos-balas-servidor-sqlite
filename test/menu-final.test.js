// test/menu-final.test.js — Menú de navegación también al final de la
// página (pedido de Yamal, 2026-12-08).
//
// El menú de arriba solo se ve al comienzo: al bajar, el cliente ya no
// lo ve. Por eso el pie de página lleva el mismo menú, con los mismos
// enlaces en el mismo orden, y con la misma regla de vista: los enlaces
// del dueño (Aprobación, Firmas, Historial) solo se ven en modo dueño,
// con la misma clase owner-only que esconde el CSS por defecto.
// Estos tests fijan eso para que una edición futura no deje el pie con
// enlaces distintos o con algo del dueño visible para los clientes.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

// Enlaces de un <nav class="...">: [{href, texto, owner}]
function enlacesDe(claseNav) {
  const inicio = html.indexOf('<nav class="' + claseNav + '"');
  assert.ok(inicio !== -1, "no se encontró el nav ." + claseNav);
  const fin = html.indexOf("</nav>", inicio);
  assert.ok(fin !== -1, "el nav ." + claseNav + " no se cierra");
  const region = html.slice(inicio, fin);
  const re = /<a href="(#[^"]+)"( class="owner-only")?>([^<]+)<\/a>/g;
  const out = [];
  let m;
  while ((m = re.exec(region)) !== null) {
    out.push({ href: m[1], texto: m[3], owner: m[2] !== undefined });
  }
  return out;
}

const ENLACES_ESPERADOS = [
  { href: "#niveles", texto: "Niveles", owner: false },
  { href: "#como-funciona", texto: "Cómo funciona", owner: false },
  { href: "#calculadora", texto: "Calculadora", owner: false },
  { href: "#solicitud", texto: "Solicitud", owner: false },
  { href: "#aprobacion", texto: "Aprobación", owner: true },
  { href: "#firmas", texto: "Firmas", owner: true },
  { href: "#historial", texto: "Historial", owner: true },
  { href: "#firma", texto: "Planilla y firma", owner: false },
  { href: "#pago", texto: "Pago y recibo", owner: false },
  { href: "#mi-historial", texto: "Mi historial", owner: false },
  { href: "#contacto", texto: "Contacto", owner: false },
];

test("el menú final existe dentro del pie de página", () => {
  const iFooter = html.indexOf("<footer>");
  const iFootnav = html.indexOf('<nav class="footnav"');
  const iCierre = html.indexOf("</footer>");
  assert.ok(iFooter !== -1, "no se encontró <footer>");
  assert.ok(iFootnav !== -1, "no se encontró el nav .footnav");
  assert.ok(iCierre !== -1, "no se encontró </footer>");
  assert.ok(iFootnav > iFooter, "el menú final debe estar dentro del pie");
  assert.ok(iFootnav < iCierre, "el menú final debe estar dentro del pie");
});

test("el menú final está después de la sección Contacto", () => {
  const iContacto = html.indexOf('<section id="contacto"');
  const iFootnav = html.indexOf('<nav class="footnav"');
  assert.ok(iContacto !== -1, "no se encontró la sección #contacto");
  assert.ok(
    iFootnav > iContacto,
    "el menú final debe ir después de Contacto"
  );
});

test("el menú final tiene los mismos enlaces que el menú de arriba, en el mismo orden", () => {
  assert.deepEqual(enlacesDe("topnav"), ENLACES_ESPERADOS);
  assert.deepEqual(enlacesDe("footnav"), ENLACES_ESPERADOS);
});

test("los enlaces del dueño del menú final están marcados owner-only", () => {
  const duenos = enlacesDe("footnav").filter((e) => e.owner);
  assert.equal(duenos.length, 3, "deben ser 3 enlaces del dueño");
  assert.deepEqual(
    duenos.map((e) => e.href),
    ["#aprobacion", "#firmas", "#historial"],
    "los enlaces del dueño son Aprobación, Firmas e Historial"
  );
});

test("los enlaces del cliente del menú final no tienen owner-only", () => {
  const clientes = enlacesDe("footnav").filter((e) => !e.owner);
  assert.equal(clientes.length, 8, "deben ser 8 enlaces del cliente");
});

test("el CSS esconde los enlaces owner-only del pie igual que los de arriba", () => {
  assert.ok(
    html.indexOf(".owner-only{display:none !important}") !== -1,
    "falta la regla que esconde .owner-only"
  );
  assert.ok(
    html.indexOf("body.owner-mode a.owner-only") !== -1,
    "los enlaces owner-only solo deben mostrarse con body.owner-mode"
  );
  assert.ok(
    html.indexOf(".footnav a{") !== -1,
    "falta el estilo de los enlaces del menú final"
  );
});
