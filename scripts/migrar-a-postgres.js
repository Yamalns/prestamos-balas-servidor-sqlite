// migrar-a-postgres.js — Copia el estado de esta versión (SQLite) a la
// versión con PostgreSQL, usando solo la API HTTP. Sirve para cuando
// el negocio crezca y convenga pasar a Postgres.
//
// Uso:
//   node scripts/migrar-a-postgres.js <origen> <destino>
//
//   origen:  dirección de la versión SQLite que está corriendo
//            (por ejemplo http://localhost:3000, o
//            https://prestamosbalas.com antes del cambio)
//   destino: dirección de la versión con PostgreSQL ya desplegada
//            (por ejemplo https://prestamosbalas.com)
//
// Cómo funciona: lee el estado completo del origen (GET /api/estado)
// y lo manda al destino (POST /api/estado). El destino lo FUSIONA
// con lo que ya tiene: ningún registro se pierde ni se duplica, y si
// un código choca con otro préstamo distinto, el destino lo renombra
// y lo avisa en la respuesta.
//
// No necesita credenciales de base de datos ni acceso a los archivos:
// solo que los dos servidores estén prendidos. El formato del estado
// es el mismo en las dos versiones, así que la copia es exacta.

const origen = process.argv[2];
const destino = process.argv[3];

if (!origen || !destino) {
  console.error(
    "Uso: node scripts/migrar-a-postgres.js <origen> <destino>\n" +
      "Ejemplo: node scripts/migrar-a-postgres.js http://localhost:3000 https://prestamosbalas.com"
  );
  process.exit(2);
}

function quitarBarra(url) {
  return String(url).replace(/\/+$/, "");
}

async function main() {
  console.log("Origen:  " + quitarBarra(origen));
  console.log("Destino: " + quitarBarra(destino));

  const resOrigen = await fetch(quitarBarra(origen) + "/api/estado", {
    cache: "no-store",
  });
  if (!resOrigen.ok) {
    throw new Error("No se pudo leer el origen (HTTP " + resOrigen.status + ").");
  }
  const estado = await resOrigen.json();
  if (!estado.ok) {
    throw new Error("El origen contestó con error: " + (estado.error || "?"));
  }
  const nCodigos = Object.keys(estado.codigos || {}).length;
  const nClientes = Object.keys((estado.historial || {}).clientes || {}).length;
  const nComprobantes = ((estado.comprobantes || {}).items || []).length;
  console.log(
    "Estado del origen: versión " + estado.version + ", " +
      nCodigos + " códigos, " + nClientes + " clientes, " +
      nComprobantes + " comprobantes."
  );
  if (estado.version === 0 && nCodigos === 0 && nClientes === 0) {
    console.log("El origen está vacío: no hay nada que migrar.");
    return;
  }

  const resDestino = await fetch(quitarBarra(destino) + "/api/estado", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      codigos: estado.codigos || {},
      firmas: estado.firmas || {},
      comprobantes: estado.comprobantes || { items: [] },
      historial: estado.historial || { clientes: {} },
    }),
  });
  if (!resDestino.ok) {
    throw new Error("No se pudo escribir en el destino (HTTP " + resDestino.status + ").");
  }
  const res = await resDestino.json();
  if (!res.ok) {
    throw new Error("El destino contestó con error: " + (res.error || "?"));
  }
  console.log("Listo. El destino quedó en versión " + res.version + ".");
  const renombrados = res.renombrados || {};
  if (Object.keys(renombrados).length) {
    console.log("Ojo: el destino renombró códigos en conflicto:", renombrados);
  }
  const falta =
    Object.keys(res.codigos || {}).length < nCodigos ||
    Object.keys((res.historial || {}).clientes || {}).length < nClientes;
  if (falta) {
    console.log("Ojo: el destino tiene menos registros que el origen, revisar a mano.");
    process.exit(1);
  }
  console.log(
    "Verificación: el destino tiene " +
      Object.keys(res.codigos || {}).length + " códigos y " +
      Object.keys((res.historial || {}).clientes || {}).length + " clientes."
  );
}

main().catch((e) => {
  console.error("Error: " + e.message);
  process.exit(1);
});
