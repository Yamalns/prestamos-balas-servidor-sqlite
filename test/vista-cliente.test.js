// test/vista-cliente.test.js — Los cuadros de aprobación solo los ve el
// dueño (decisión de Yamal, 2026-12-08).
//
// Los clientes solo ven: su solicitud, su cuadrito para firmar, su
// historial (consulta con carnet + código) y sus pagos, más la
// información pública (calculadora, niveles, cómo funciona, contacto).
// Nada del dueño: ni la aprobación, ni las firmas, ni el historial de
// clientes, ni los paneles de QR/WhatsApp, ni la revisión de
// comprobantes, ni el registro de códigos, ni sus enlaces del menú.
//
// Auditoría 2026-12-08: el mecanismo ya estaba completo y no se encontró
// ninguna fuga en la vista de cliente: las tres secciones del dueño, los
// tres enlaces del menú y los dos paneles de ajuste ya tenían la clase
// owner-only, que el CSS esconde por defecto; la revisión de
// comprobantes vive dentro de #historial (oculta) y el registro de
// códigos dentro de #aprobacion (oculta); el banner de modo dueño está
// escondido por defecto. Estos tests fijan esa auditoría para que una
// edición futura no vuelva a mostrar algo del dueño.
// Advertencia fuera del alcance de la vista: el modo dueño también se
// puede activar con el enlace que lleva «dueno» + el PIN (la clave está
// en el código de la página y no hay bloqueo por intentos), y /api/estado
// no tiene clave — eso es la seguridad pendiente ya conocida, no la
// vista; acá solo se verifica lo que se ve sin modo dueño.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const html = fs.readFileSync(
  path.join(__dirname, "..", "public", "index.html"),
  "utf8"
);

// Etiqueta de apertura del elemento con ese id (o null si no existe).
function etiquetaDe(id) {
  const i = html.indexOf('id="' + id + '"');
  if (i === -1) return null;
  const inicio = html.lastIndexOf("<", i);
  const fin = html.indexOf(">", i);
  return html.slice(inicio, fin + 1);
}

function tieneOwnerOnly(id) {
  const tag = etiquetaDe(id);
  assert.ok(tag, "no se encontró el elemento #" + id);
  return tag.indexOf("owner-only") !== -1;
}

// Rango de una sección: desde su <section ...> hasta el siguiente <section.
function rangoSeccion(id) {
  const inicio = html.indexOf('<section id="' + id + '"');
  assert.ok(inicio !== -1, "no se encontró la sección #" + id);
  let fin = html.indexOf("<section", inicio + 1);
  if (fin === -1) fin = html.length;
  return html.slice(inicio, fin);
}

test("las secciones del dueño están marcadas owner-only", () => {
  ["aprobacion", "firmas", "historial"].forEach((id) => {
    assert.ok(tieneOwnerOnly(id), "#" + id + " debe tener class owner-only");
  });
});

test("los enlaces del menú a las secciones del dueño están ocultos", () => {
  ["#aprobacion", "#firmas", "#historial"].forEach((href) => {
    const i = html.indexOf('<a href="' + href + '"');
    assert.ok(i !== -1, "no se encontró el enlace del menú a " + href);
    const tag = html.slice(i, html.indexOf(">", i) + 1);
    assert.ok(
      tag.indexOf("owner-only") !== -1,
      "el enlace del menú a " + href + " debe tener class owner-only"
    );
  });
});

test("los paneles de cambio de QR y WhatsApp están ocultos", () => {
  ["qrAdmin", "waAdmin"].forEach((id) => {
    assert.ok(tieneOwnerOnly(id), "#" + id + " debe tener class owner-only");
  });
});

test("el CSS esconde lo del dueño por defecto y solo lo muestra en modo dueño", () => {
  assert.ok(
    html.indexOf(".owner-only{display:none !important}") !== -1,
    "falta la regla que esconde .owner-only"
  );
  assert.ok(
    html.indexOf(
      "body.owner-mode section.owner-only,body.owner-mode details.owner-only{display:block !important}"
    ) !== -1,
    "las secciones owner-only solo deben mostrarse con body.owner-mode"
  );
  assert.ok(
    html.indexOf("body.owner-mode a.owner-only") !== -1,
    "los enlaces owner-only solo deben mostrarse con body.owner-mode"
  );
  assert.ok(
    html.indexOf(".owner-banner{display:none") !== -1,
    "el banner de modo dueño debe estar escondido por defecto"
  );
  assert.ok(
    html.indexOf("body.owner-mode .owner-banner{display:flex !important}") !== -1,
    "el banner solo debe mostrarse en modo dueño"
  );
});

test("la revisión de comprobantes vive dentro de la sección Historial (oculta)", () => {
  const hist = rangoSeccion("historial");
  assert.ok(hist.indexOf('id="compPendientes"') !== -1);
  assert.ok(hist.indexOf("Comprobantes por revisar") !== -1);
  assert.ok(hist.indexOf('id="compAprobados"') !== -1);
});

test("el registro de códigos vive dentro de la sección Aprobación (oculta)", () => {
  const ap = rangoSeccion("aprobacion");
  assert.ok(ap.indexOf('id="codigosEmitidos"') !== -1);
  assert.ok(ap.indexOf("Códigos de firma emitidos") !== -1);
  assert.ok(ap.indexOf('id="apDocCodigo"') !== -1, "la planilla de aprobación");
});

test("la lista de firmas vive dentro de la sección Firmas (oculta)", () => {
  const f = rangoSeccion("firmas");
  assert.ok(f.indexOf('id="firmasLista"') !== -1);
});

test("las secciones del cliente NO están marcadas owner-only", () => {
  [
    "niveles",
    "como-funciona",
    "calculadora",
    "solicitud",
    "firma",
    "pago",
    "mi-historial",
    "contacto",
  ].forEach((id) => {
    assert.ok(
      !tieneOwnerOnly(id),
      "#" + id + " es del cliente y no debe tener owner-only"
    );
  });
});

test("la casilla de la clave del dueño está escondida por defecto", () => {
  assert.ok(
    html.indexOf(".owner-pin-box{display:none") !== -1,
    "la casilla del PIN no debe verse sin tocar el escudo"
  );
  assert.ok(
    html.indexOf(".owner-pin-box.show{display:block}") !== -1,
    "la casilla del PIN solo se muestra al tocar el escudo"
  );
});

test("el modo dueño solo se activa con el PIN (tecleado o en el enlace)", () => {
  // Un solo lugar prende el modo dueño.
  const prendidos = html.split('classList.add("owner-mode")').length - 1;
  assert.equal(prendidos, 1, "el modo dueño debe prenderse en un solo lugar");
  // La entrada por enlace exige la palabra «dueno» Y el PIN.
  assert.ok(
    html.indexOf(
      'if (/dueno/i.test(q) && q.indexOf(OWNER_PIN) !== -1) activarModoDueno();'
    ) !== -1,
    "el enlace de dueño debe exigir dueno + PIN"
  );
  // La entrada por teclado exige el PIN exacto.
  assert.ok(
    html.indexOf("ownerPinInput.value.trim() === OWNER_PIN") !== -1,
    "la clave tecleada debe compararse con el PIN"
  );
});
