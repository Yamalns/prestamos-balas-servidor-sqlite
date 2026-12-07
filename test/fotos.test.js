// test/fotos.test.js — Pruebas de las fotos de la solicitud.
//
// El cliente sube sus fotos (carnet, foto actual, QR de depósito) desde
// el formulario y el dueño las ve en la página, sin depender de que el
// cliente las adjunte a mano en WhatsApp (el botón de WhatsApp solo
// manda texto y no puede llevar adjuntos).
//
// Cubre: subir una foto y verla después por su URL, listar las fotos de
// una solicitud, rechazos (código inválido, rol inválido, contenido que
// no es foto, foto demasiado grande, intento de escapar de la carpeta)
// y que volver a subir el mismo rol reemplaza la foto.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { crearBase, iniciarEsquema, cerrarBase } = require("../db");
const { crearApp } = require("../server");

const ID = "SOL-ABC123";

function fotoBase64(contenido, mime) {
  return (
    "data:" +
    mime +
    ";base64," +
    Buffer.from(contenido, "utf8").toString("base64")
  );
}

async function preparar(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pb-fotos-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const base = crearBase(":memory:");
  await iniciarEsquema(base);
  t.after(() => cerrarBase(base));
  const app = crearApp(base, { fotosDir: path.join(dir, "fotos") });
  const servidor = await new Promise((res) => {
    const s = app.listen(0, () => res(s));
  });
  t.after(() => servidor.close());
  return "http://127.0.0.1:" + servidor.address().port;
}

async function subir(baseUrl, cuerpo) {
  const r = await fetch(baseUrl + "/api/foto", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo),
  });
  return { status: r.status, json: await r.json() };
}

test("subir una foto JPG y verla después por su URL y en el listado", async (t) => {
  const baseUrl = await preparar(t);
  const contenido = "foto-jpeg-de-prueba";
  const r = await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: fotoBase64(contenido, "image/jpeg"),
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.id, ID);
  assert.equal(r.json.rol, "carnet-frente");
  assert.equal(r.json.url, "/api/foto/" + ID + "/carnet-frente");

  const bajada = await fetch(baseUrl + r.json.url);
  assert.equal(bajada.status, 200);
  assert.equal(bajada.headers.get("content-type"), "image/jpeg");
  assert.equal(await bajada.text(), contenido);

  const lista = await (await fetch(baseUrl + "/api/fotos/" + ID)).json();
  assert.equal(lista.ok, true);
  assert.equal(lista.id, ID);
  assert.deepEqual(lista.fotos, [
    { rol: "carnet-frente", url: "/api/foto/" + ID + "/carnet-frente" },
  ]);
});

test("varios roles de la misma solicitud se listan en orden", async (t) => {
  const baseUrl = await preparar(t);
  await subir(baseUrl, {
    id: ID,
    rol: "qr-deposito",
    foto: fotoBase64("qr", "image/png"),
  });
  await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: fotoBase64("frente", "image/jpeg"),
  });
  await subir(baseUrl, {
    id: ID,
    rol: "foto-actual",
    foto: fotoBase64("foto", "image/webp"),
  });
  const lista = await (await fetch(baseUrl + "/api/fotos/" + ID)).json();
  assert.deepEqual(
    lista.fotos.map((f) => f.rol),
    ["carnet-frente", "foto-actual", "qr-deposito"]
  );
  const png = await fetch(baseUrl + "/api/foto/" + ID + "/qr-deposito");
  assert.equal(png.headers.get("content-type"), "image/png");
  assert.equal(await png.text(), "qr");
});

test("una solicitud sin fotos devuelve la lista vacía, no un error", async (t) => {
  const baseUrl = await preparar(t);
  const r = await fetch(baseUrl + "/api/fotos/SOL-ZZZ999");
  assert.equal(r.status, 200);
  const lista = await r.json();
  assert.equal(lista.ok, true);
  assert.deepEqual(lista.fotos, []);
});

test("código de solicitud inválido se rechaza en los tres endpoints", async (t) => {
  const baseUrl = await preparar(t);
  const malo = await subir(baseUrl, {
    id: "SOL-12",
    rol: "carnet-frente",
    foto: fotoBase64("x", "image/jpeg"),
  });
  assert.equal(malo.status, 400);
  assert.equal(malo.json.ok, false);

  const lista = await fetch(baseUrl + "/api/fotos/xxx");
  assert.equal(lista.status, 400);

  const foto = await fetch(baseUrl + "/api/foto/xxx/carnet-frente");
  assert.equal(foto.status, 404);
});

test("rol inválido se rechaza", async (t) => {
  const baseUrl = await preparar(t);
  const r = await subir(baseUrl, {
    id: ID,
    rol: "avatar",
    foto: fotoBase64("x", "image/jpeg"),
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.ok, false);
});

test("contenido que no es foto se rechaza", async (t) => {
  const baseUrl = await preparar(t);
  const textoPlano = await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: "data:text/plain;base64," + Buffer.from("hola").toString("base64"),
  });
  assert.equal(textoPlano.status, 400);

  const sinDataUrl = await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: "hola",
  });
  assert.equal(sinDataUrl.status, 400);

  const sinFoto = await subir(baseUrl, { id: ID, rol: "carnet-frente" });
  assert.equal(sinFoto.status, 400);
});

test("foto demasiado grande se rechaza con 413", async (t) => {
  const baseUrl = await preparar(t);
  const grande = Buffer.alloc(3 * 1024 * 1024 + 1, 0).toString("base64");
  const r = await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: "data:image/jpeg;base64," + grande,
  });
  assert.equal(r.status, 413);
  assert.equal(r.json.ok, false);
});

test("volver a subir el mismo rol reemplaza la foto anterior", async (t) => {
  const baseUrl = await preparar(t);
  await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: fotoBase64("primera", "image/png"),
  });
  const segunda = await subir(baseUrl, {
    id: ID,
    rol: "carnet-frente",
    foto: fotoBase64("segunda", "image/jpeg"),
  });
  assert.equal(segunda.status, 200);

  const bajada = await fetch(baseUrl + "/api/foto/" + ID + "/carnet-frente");
  assert.equal(bajada.headers.get("content-type"), "image/jpeg");
  assert.equal(await bajada.text(), "segunda");

  const lista = await (await fetch(baseUrl + "/api/fotos/" + ID)).json();
  assert.equal(lista.fotos.length, 1);
});

test("intento de escapar de la carpeta de fotos se rechaza", async (t) => {
  const baseUrl = await preparar(t);
  const porId = await subir(baseUrl, {
    id: "SOL-ABC123/../../x",
    rol: "carnet-frente",
    foto: fotoBase64("x", "image/jpeg"),
  });
  assert.equal(porId.status, 400);

  const porRol = await subir(baseUrl, {
    id: ID,
    rol: "../../etc",
    foto: fotoBase64("x", "image/jpeg"),
  });
  assert.equal(porRol.status, 400);

  const porUrl = await fetch(baseUrl + "/api/foto/SOL-ABC123/..%2F..%2Fx");
  assert.equal(porUrl.status, 404);
});

test("foto que no existe devuelve 404", async (t) => {
  const baseUrl = await preparar(t);
  const r = await fetch(baseUrl + "/api/foto/" + ID + "/qr-deposito");
  assert.equal(r.status, 404);
  assert.equal((await r.json()).ok, false);
});

test("la página ya trae el código de subida y el código de solicitud", async (t) => {
  const baseUrl = await preparar(t);
  const pagina = await (await fetch(baseUrl + "/")).text();
  assert.ok(pagina.indexOf("/api/foto") !== -1);
  assert.ok(pagina.indexOf("Código de solicitud") !== -1);
  assert.ok(pagina.indexOf("Fotos de la solicitud") !== -1);
});
