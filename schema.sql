-- schema.sql — Tabla del estado compartido de Préstamos Balas (SQLite).
-- El servidor la crea sola al arrancar (iniciarEsquema); este archivo
-- es solo para revisarla o crearla a mano si hace falta.
--
-- Todo el estado vive en una sola fila (id = 1):
--   datos:   { codigos, firmas, comprobantes, historial } (JSON en texto)
--   version: sube en cada escritura; los aparatos lo usan para saber
--            si algo cambió en otro lado.
-- La base es un archivo (datos/prestamos-balas.db en local,
-- /data/prestamos-balas.db en el volumen de Railway).

CREATE TABLE IF NOT EXISTS pb_estado (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  datos TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%d %H:%M:%f', 'now'))
);

INSERT OR IGNORE INTO pb_estado (id, datos, version)
VALUES (1,
  '{"codigos":{},"firmas":{},"comprobantes":{"items":[]},"historial":{"clientes":{}}}',
  0);
