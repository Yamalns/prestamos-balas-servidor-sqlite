# Préstamos Balas — Versión con servidor (SQLite)

La misma página de siempre (la v25 del artefacto `prestamos-balas-pagina-web`),
pero con servidor: los datos ya no viven solo en cada teléfono, sino en
un archivo SQLite dentro del mismo servicio. El teléfono y la computadora
ven lo mismo, y el público y Yamal como dueño prueban en la misma página
viva: **https://prestamosbalas.com**.

- **Página:** `public/index.html` — la v25 del artefacto
  `prestamos-balas-pagina-web` con los parches del servidor y los
  cambios que Yamal fue pidiendo después (fotos, reglas de crédito,
  QR/WhatsApp en el servidor, tramos de tasa por monto, aviso de
  firma solo del dueño, mensaje de pago amortizable). Se edita
  **directamente en este archivo**: `scripts/parchear-pagina.js`
  regenera la página desde el export v25 y NO contiene esos cambios
  — si se vuelve a correr, se pierden y hay que reaplicarlos (ver
  "Regeneración de la página" abajo).
- **Servidor:** `server.js` (Node.js + Express) + `db.js` (SQLite con
  `node:sqlite`, incluido en Node, sin dependencias extra).
- **Base:** un archivo SQLite con una tabla `pb_estado`, una sola fila
  con todo el estado (`codigos`, `firmas`, `firmasEventos`,
  `comprobantes`, `historial`, `config`) y un número de versión. Ver
  `schema.sql`.
- **Un solo servicio:** no hay base separada prendida. Por eso el uso
  cabe en los $5 del plan Hobby (ver Costo).

## Qué cambió respecto a la v25 (y qué NO)

**Cambió solo la capa de almacenamiento** (localStorage → API), más dos
cosas pedidas por Yamal:

1. **Enlace del dominio (pedido 2026-12-03):** en `prestamosbalas.com`
   el mensaje de aprobación de WhatsApp lleva siempre
   `https://prestamosbalas.com#firma-PB1-XXX` (con el código dentro del
   enlace), nunca el de Muse. Aunque en el teléfono haya un enlace viejo
   de Muse guardado, el dominio manda. Fuera del dominio, el
   comportamiento viejo se mantiene (enlace de Muse detectado o respaldo
   pegado). Cubierto por `test/enlace.test.js`.
2. **Respaldo:** el JSON de respaldo ahora incluye también las firmas
   y los eventos de firma (versión 5). Los respaldos viejos se siguen
   importando igual.
3. **Tramos de tasa por monto (pedido 2026-12-08):** la tasa de un
   préstamo nuevo sale del MONTO, no del nivel: hasta Bs 700, 8%
   mensual; de Bs 701 a Bs 2.500, 7%; de Bs 2.501 a Bs 5.000, 5,5%.
   El primer préstamo ahora topa en Bs 700 (antes Bs 500). El nivel
   (Bueno/Regular/Malo) sigue existiendo para la evaluación, los
   topes y el garante. El desglose interés/cargos mantiene la
   proporción de la estructura del 8% (3,4% interés + 4,6% cargos):
   7% → interés 2,98% + cargos 4,02%; 5,5% → interés 2,34% +
   cargos 3,16%. La tasa queda guardada en el registro de la
   aprobación (`ti`/`tc`), así la planilla la conserva aunque
   cambien los tramos después; los préstamos aprobados antes de este
   cambio conservan su tasa de nivel. Cubierto por
   `test/tramos-tasa.test.js`.
4. **Aviso de firma solo para el dueño (pedido 2026-12-08):** cuando
   un cliente firma su planilla con su código, queda un evento
   (nombre, código, fecha y hora) en el estado sincronizado, y el
   dueño lo ve en la sección «Firmas» (detrás del PIN), con un botón
   para ver la planilla firmada completa. En la vista de cliente no
   se ve nada de esto. Cubierto por `test/firmas.test.js`.
5. **Pago amortizable (pedido 2026-12-08):** en la calculadora y en
   el PDF de la planilla se explica que cada cuota paga el interés
   del mes y una parte del capital; que el cliente paga su cuota cada
   mes; y que si tiene todo el capital, puede devolverlo antes de
   tiempo y terminar el préstamo.
6. **Aviso de firma en el mensaje y en la planilla (pedido
   2026-12-08):** los clientes descargaban la planilla y creían que
   con eso ya habían firmado, sin volver al link. Ahora el mensaje de
   WhatsApp de aprobación EMPIEZA con «¡FUE APROBADO! Entrá al link
   y tocá ACEPTAR Y FIRMAR — eso firma tu préstamo. Solo descargar
   la planilla NO firma nada.» (en las dos variantes, completa y
   parcial), y la planilla PDF lleva un cuadro grande arriba de todo
   con «¡ATENCIÓN! Esto todavía NO está firmado. Para firmar: abrí
   el enlace que te llegó por WhatsApp y tocá ACEPTAR Y FIRMAR.»
   (solo la planilla sin firmar; la firmada trae su banda
   «FIRMADA POR EL CLIENTE»). El «⚠» no se pone en el PDF porque
   usa WinAnsi y saldría como «?». Cubierto por
   `test/aviso-firma.test.js`.
7. **Días de espera en el registro de códigos (pedido 2026-12-08):**
   en «Códigos de firma emitidos» cada código sin firmar muestra
   hace cuánto espera («Sin firmar — hace 3 días», «Sin firmar —
   hoy»); sin fecha guardada dice solo «Sin firmar», sin inventar
   fecha. El botón manual «Marcar firmado» no cambia. Cubierto por
   `test/aviso-firma.test.js`.
8. **Vista de cliente auditada (pedido 2026-12-08):** el cliente
   solo ve solicitud, firma, pago, mi-historial y la información
   pública. Aprobación, Firmas, Historial, revisión de
   comprobantes, registro de códigos y los paneles de QR/WhatsApp
   están detrás de la clase `owner-only` (escondida por defecto, se
   muestra solo con `body.owner-mode` tras el PIN). Auditoría
   2026-12-08: no había ninguna fuga en la vista. Cubierto por
   `test/vista-cliente.test.js`. Ojo: el modo dueño también se puede
   activar con el enlace que lleva «dueno» + el PIN (la clave está
   en el código de la página, sin bloqueo por intentos) y
   `/api/estado` no tiene clave — esa seguridad sigue pendiente,
   acá solo se verificó lo que se ve sin modo dueño.

**No cambió nada más:** mismo aspecto, mismos textos, mismos flujos
(solicitud, aprobación, planilla, firma con código, comprobante,
recibo), misma casilla de depósito, mismo escudo + código 8337 para
el modo dueño, mismos PDFs (salvo el cuadro de aviso en la planilla
sin firmar) y mismo mensaje de WhatsApp (salvo el aviso de firma al
inicio de la aprobación).
El QR y el WhatsApp de "Ajuste del negocio" ahora se guardan en el
servidor (ver "QR de pago y WhatsApp del negocio" abajo): lo que el
dueño cambia en el panel se ve para todos automáticamente, sin
editar el archivo.

## Cómo funciona la sincronización

- Al abrir la página, el teléfono manda lo que tiene guardado al
  servidor, que lo une con lo de los demás aparatos y devuelve el
  estado completo. Así el primer teléfono que abre la página del
  servidor sube sus datos viejos sin hacer nada especial.
- Cada vez que algo cambia (aprobación, firma, comprobante, pago), la
  página lo manda al servidor (con una pausa de 400 ms para no mandar
  dos veces lo mismo).
- Cada 30 segundos, si la página está visible, pregunta si algo cambió
  en otro aparato y lo trae. Así Yamal ve la firma o el comprobante
  del cliente sin recargar.
- Si el servidor no responde, la página sigue funcionando en modo
  local, como la versión estática: nada se pierde, y lo que se hizo
  sin conexión sube cuando vuelve a haber.
- El servidor **fusiona** en vez de reemplazar: si dos aparatos
  escriben a la vez, ningún registro se pierde. Si dos préstamos
  distintos terminan con el mismo código (dos aprobaciones casi
  simultáneas), el segundo se guarda con el siguiente código libre y
  el servidor lo avisa en la respuesta. Los comprobantes no se
  duplican (se detectan por su huella, como antes). Cubierto por
  `test/merge.test.js`, `test/servidor.test.js` y `test/sqlite.test.js`.

## Por qué los datos no se pierden: el volumen

La base es un archivo. Si el archivo viviera solo dentro del
contenedor del servicio, se borraría en cada redespliegue. Por eso en
Railway el archivo vive en un **volumen**: un disco aparte que queda
pegado al servicio y sobrevive reinicios y redespliegues. Sin volumen
no hay que desplegar (ver el paso 3).

- En local el archivo es `datos/prestamos-balas.db` (se crea solo).
- En Railway es `/data/prestamos-balas.db` (variable `SQLITE_PATH`).
- Junto a la base quedan dos archivos chicos (`-wal` y `-shm`, del
  modo WAL): son parte de la base, no se borran a mano.
- Las fotos de las solicitudes (carnet, foto actual, QR de depósito)
  viven en archivos en la carpeta `fotos` junto a la base: en local
  `datos/fotos/`, en Railway `/data/fotos/`, dentro del mismo volumen,
  así sobreviven reinicios y redespliegues igual que la base. Cada
  solicitud tiene su carpeta (`SOL-XXXXXX`) con un archivo por foto.
- La escritura es con `synchronous = FULL`: cada cambio llega al
  disco antes de contestar, así un reinicio no deja un pago a medias.
- Con 5 clientes (y aun con cientos), la base pesa kilobits: el
  volumen de 1 GB sobra por años.

## Fotos de la solicitud (carnet, foto actual, QR)

Antes, las fotos del cliente solo viajaban si él las adjuntaba a mano
en WhatsApp: el botón de WhatsApp solo manda texto y no puede llevar
adjuntos, así que cuando el cliente no las adjuntaba, el dueño no las
veía en ningún lado. Ahora la página las sube solas al servidor:

- Al elegir una foto en el formulario, la página la achica (máx. 1200
  px, JPEG 0.8) y la sube a `POST /api/foto` con el código de la
  solicitud (`SOL-XXXXXX`, uno por solicitud) y el rol de la foto
  (carnet-frente, carnet-reverso, foto-actual, qr-deposito y las tres
  del garante). La foto queda en `fotos/<SOL-XXXXXX>/<rol>.jpg`.
- El texto de la solicitud lleva la línea `Código de solicitud:
  SOL-XXXXXX`. En Aprobación, al pegar la solicitud, el dueño ve las
  fotos en miniatura (toca una para verla grande). El código queda
  guardado en el registro de la aprobación, así las fotos también se
  ven en el historial del cliente (tocando su nombre).
- Si una foto no se pudo subir (sin señal, servidor caído), el
  formulario sigue funcionando como antes: la foto solo se anota y el
  cliente la adjunta en el chat de WhatsApp.
- Límites: solo JPG, PNG o WebP, máximo 3 MB por foto. Sin clave,
  como el resto de la API (ver "Privacidad de la API" abajo). Las
  fotos no viajan en el respaldo JSON ni en la migración a Postgres
  (son archivos en el volumen, no registros de la base).

## Reglas de crédito nuevas (decisión de Yamal, 2026-12-07; tramos y tope actualizados 2026-12-08)

- **Primera vez: tope Bs 700** (desde el 2026-12-08; antes Bs 500).
  Un cliente sin ningún préstamo previo (ni código ni historial con
  su carnet) solo puede pedir hasta Bs 700, y la página le dice:
  "Te ofrecemos hasta Bs 700 porque recién estás construyendo tu
  crédito con Préstamos Balas."
- **Garante obligatorio en la primera vez, desde la solicitud
  (2026-12-08):** el formulario de solicitud pregunta "¿Es tu
  primera vez pidiendo un préstamo con Préstamos Balas?" (Sí / No).
  Si es primera vez, el garante es obligatorio (nombre, celular y
  foto actual del garante): el select de garante queda fijo en
  "sí" y la solicitud no se arma — ni se envía por WhatsApp, ni se
  copia, ni se descarga — sin garante, con el mensaje: "Como es tu
  primera vez, necesitás un garante sí o sí: tu primer préstamo es
  de hasta Bs 700, máximo 3 meses y con garante." Si no es primera
  vez, el garante sigue siendo opcional, como antes. El texto de
  la solicitud que viaja por WhatsApp lleva "Primera vez pidiendo
  un préstamo: Sí / No" y los datos del garante cuando se lo
  cargó. La validación de la aprobación (tramo 1 exige garante)
  queda como red de seguridad, sin tocar. Tests:
  `test/solicitud-garante.test.js`.
- **Menú final al pie (2026-12-08):** el menú de arriba solo se ve al
  comienzo, así que el pie de página lleva el mismo menú, con los
  mismos enlaces en el mismo orden (Niveles, Cómo funciona,
  Calculadora, Solicitud, Aprobación, Firmas, Historial, Planilla y
  firma, Pago y recibo, Mi historial, Contacto), con el mismo estilo
  azul marino. Los enlaces del dueño llevan la misma clase
  `owner-only` que los de arriba: solo se ven en modo dueño, y los
  clientes no los ven. Tests: `test/menu-final.test.js`.
- **Cargar respaldo con fusión, config en el respaldo y resguardo
  contra estado vacío (2026-12-08):** en Historial, junto a
  "Descargar respaldo del historial", el botón "Cargar respaldo"
  restaura un respaldo JSON fusionando (no borra lo del teléfono):
  une códigos, clientes, pagos, comprobantes, firmas y eventos por
  clave; si un código choca con otro préstamo, lo renombra al
  siguiente PB1-NNN libre y lo avisa; la config (WhatsApp, qrVersion,
  qrVence) se fusiona prefiriendo valores no vacíos, así el QR del
  teléfono no se pierde si el respaldo no trae config. Los respaldos
  viejos sin config se importan igual. Al terminar guarda en local y
  sincroniza al servidor. "Descargar respaldo del historial" ahora
  incluye la config en el JSON. Y la sincronización ya no borra los
  datos del teléfono: si el servidor devuelve un estado vacío
  mientras el teléfono tiene datos, no se aplica (se sube lo local);
  solo se aplica un estado del servidor más nuevo que el local.
  Tests: `test/respaldo-sync.test.js`.
- **Guardar en el servidor, manual (2026-12-08):** los botones
  generales viven SOLO al final de todo, en el pie de la página
  (solo modo dueño): "Actualizar página" y "Guardar en servidor y
  actualizar página". No hay botones de guardar en el resumen "Hoy"
  de arriba (solo información) ni en Historial (ahí quedan solo
  "Descargar respaldo del historial" y "Cargar respaldo", que son
  respaldo, no guardar). El dueño hace cambios en cualquier módulo o
  sección y al final de todo aprieta guardar y actualizar.
  "Actualizar página" trae lo último del servidor con GET
  `/api/estado` y lo aplica solo si la versión es más nueva (nunca
  aplica un estado vacío del servidor), con confirmación "Página
  actualizada el DD/MM/AAAA HH:MM"; "Guardar en servidor y
  actualizar página" primero envía todo lo local y después trae lo
  último, con confirmación "Guardado y actualizado el DD/MM/AAAA
  HH:MM". Si algo falla, error en claro sin borrar nada local. Si
  hay cambios locales sin mandar, "Actualizar página" los manda
  primero para no perderlos. Tests: `test/respaldo-sync.test.js`.
- **La página se actualiza sola (2026-12-08):** cada 30 segundos
  (solo con la página visible) un sondeo trae lo último del servidor
  y lo aplica sin que el dueño toque ningún botón. Arriba, en el
  resumen "Hoy", se ve "Actualizado solo: DD/MM/AAAA HH:MM" (y "· se
  aplicaron cambios del servidor" cuando el sondeo trajo algo nuevo).
  Sin conexión, la línea queda con la última hora buena y no miente.
  Tests: `test/respaldo-sync.test.js`.
- **Firmas con firmados sin evento y detalle clicable (2026-12-08):**
  la sección Firmas también muestra los códigos con estado
  "firmado" aunque no tengan evento (la fecha sale del campo
  "firmado" del código o del registro de firmas, sin sobrescribir un
  evento existente). Al tocar el nombre de un cliente se abre su
  historial completo (crédito y pagos cuota por cuota) y las fotos
  de su solicitud, igual que en Historial; funciona tanto para
  firmas del cliente como para códigos marcados con "Marcar firmado"
  por el dueño (que refresca Firmas). Tests:
  `test/firmas-detalle.test.js`.
- **Historial: todos los clientes, con fotos y depósito
  (2026-12-08):** la lista de Historial incluye a TODOS los
  clientes conocidos (los del historial con pagos y los de los
  códigos de aprobación, aunque todavía no hayan pagado nada), así
  los firmados sin pagos (Kevin, Rosa María) también aparecen. Cada
  cliente se ve como un icono redondo con su foto (la que subió en
  su solicitud, puesta automáticamente) y su nombre; sin foto, un
  círculo con sus iniciales. Al tocar el icono se abre TODO lo de él
  en un solo lugar: su foto, su QR, los datos del depósito (banco y
  cuenta), su historial (crédito y pagos cuota por cuota) y el
  respaldo del garante, con clic para ver cada foto grande. Las
  fotos se cargan del servidor (`/data/fotos/`, código SOL-XXXXXX);
  si el cliente no tiene fotos, dice "Sin fotos". El código queda
  ligado a su solicitud por el `solId`: viaja en el enlace de
  aprobación, se guarda al importar el código del enlace y no se
  borra al importar un respaldo que lo trae vacío; y si un préstamo
  quedó sin ligar (por ejemplo Rosa María, PB1-002), el dueño puede
  vincular o cambiar el código SOL-XXXXXX desde el mismo detalle.
  **Subir las fotos desde el teléfono del dueño (2026-12-08):** si la
  solicitud llegó con las fotos como "cargada — la adjunto en este
  chat", esas fotos nunca llegaron al servidor (la subida falló) y
  solo están como adjuntos en el chat de WhatsApp, con el nombre
  original del teléfono (un UUID, por ejemplo
  `18d5a954-3ca4-4e55-933f-4f993ac34733.jpeg`). Un UUID NO es una ruta
  del servidor y no hay código SOL que encontrar: el control Vincular
  no acepta UUIDs. En el detalle del cliente, el dueño tiene "Subir
  las fotos de la solicitud" (carnet anverso y reverso, foto actual y
  QR de depósito): las elige desde su teléfono, se suben a
  `POST /api/foto` con su rol, y si el préstamo no tenía SOL se crea
  uno nuevo y se liga solo. Así el detalle de Rosa María muestra su
  foto redonda, su QR, su carnet y su foto actual. Tests:
  `test/firmas-detalle.test.js`.
  Si el historial está vacío, no se rompe. Tests:
  `test/firmas-detalle.test.js` y `test/respaldo-sync.test.js`.
- **Resumen "Hoy" para el dueño (2026-12-08):** arriba de la página,
  solo modo dueño: quién paga hoy, quién está atrasado (con días de
  atraso), qué códigos faltan firmar (con hace cuánto esperan) y qué
  comprobantes hay que revisar. Las fechas salen del historial y de
  los códigos; si el historial está vacío, no se rompe. Si no hay
  nada, dice "No hay nada pendiente hoy." Se actualiza al entrar
  como dueño y al sincronizar con el servidor. Tests:
  `test/firmas-detalle.test.js`.
- **"Guardado en el servidor ✓" junto al QR y al WhatsApp
  (2026-12-08):** en el panel de cambiar el QR y en el de WhatsApp,
  una línea que dice "Guardado en el servidor ✓ DD/MM/AAAA HH:MM"
  cuando los ajustes quedan guardados en el servidor. El gancho se
  dispara de verdad al subir o cambiar el QR (POST `/api/qr-pago`)
  y al agregar, quitar o restaurar un número de WhatsApp, y el panel
  del QR ya no se cierra solo al subir (ahí mismo se ve el
  guardado). Si no se guardó, error en claro. No hay botones de
  guardar dentro de esas secciones: los botones van al final de la
  página. Tests: `test/respaldo-sync.test.js` y
  `test/ajustes-negocio.test.js`.
- **Tasa por monto (2026-12-08):** la tasa de un préstamo nuevo sale
  del MONTO, no del nivel: hasta Bs 700, 8% mensual; de Bs 701 a
  Bs 2.500, 7%; de Bs 2.501 a Bs 5.000, 5,5%. El nivel
  (Bueno/Regular/Malo) sigue existiendo para la evaluación, los topes
  y el garante, pero la tasa de la calculadora, la planilla y la
  aprobación es la del tramo. En la calculadora los tres cuadritos
  son los tres tramos ("Tu tasa según el monto"): tocar uno mueve el
  monto a ese tramo (700 / 2.500 / 5.000). La calculadora ya no
  limita por nivel (monto hasta Bs 5.000, plazo hasta 12 meses); solo
  el tope personal por carnet sigue limitando el monto. El desglose
  interés/cargos mantiene la proporción de la estructura del 8%
  (3,4% interés + 4,6% cargos): 7% → interés 2,98% + cargos 4,02%;
  5,5% → interés 2,34% + cargos 3,16%. La tasa queda guardada en el
  registro (`ti`/`tc`); si un préstamo viejo no la tiene, se usa la
  tasa de su nivel, como antes.
- **Tramo aprobado en el formulario de Aprobación (2026-12-08):** el
  desplegable "Nivel aprobado" pasó a ser "Tramo aprobado" y muestra
  los tres tramos, igual que los cuadritos de la calculadora:
  "Crédito nuevo / Crédito malo — Bs 1 a 700 — 8% mensual",
  "Bs 701 a 2.500 — 7% mensual" y "Bs 2.501 a 5.000 — 5,5%
  mensual". Al elegir un tramo, el monto aprobado salta a su tope
  (700 / 2.500 / 5.000); si el monto cambia a mano, el tramo sigue
  al monto. **El tramo implica el nivel 1:1** (`pbNivelDeTramo`):
  tramo 1 → Malo, tramo 2 → Regular, tramo 3 → Bueno. El nivel se
  sigue guardando en el registro (`nv`) y se muestra en la planilla,
  el historial y el mensaje de WhatsApp, como antes. Las reglas del
  nivel siguen vivas en la validación (`erroresDeTramo`, que
  reemplaza a `erroresDeNivel` en la aprobación): en el tramo 1 el
  garante es obligatorio y el plazo máximo es de 3 meses. El tope
  de Malo en `PERFILES` pasó de Bs 1.000 a Bs 700 (el tope del tramo
  1); sus tasas no se tocan y `PERFILES` sigue siendo el fallback de
  tasa para préstamos viejos sin `ti`/`tc`. La tarjeta Malo de la
  sección Niveles y el desplegable de nivel del historial también
  dicen Bs 700. El desplegable de nivel del historial (`hp-nivel`)
  sigue registrando el nivel (`nv`) de un plan cargado a mano.
  Consecuencia a tener en cuenta: un cliente nuevo que pide Bs 700
  queda en nivel Malo (antes quedaba en Regular / Nuevo), así que
  su primer préstamo exige garante y dura como máximo 3 meses; eso
  es lo que Yamal pidió al llamar al tramo 1 "Crédito nuevo /
  Crédito malo". Tests: `test/aprobacion-tramos.test.js`.
- **Un solo préstamo vigente por persona.** Con un préstamo activo
  (saldo restante mayor a cero, no anulado ni cancelado) no se puede
  abrir otro, ni con el mismo carnet ni con la misma cuenta de
  depósito (mismo número y mismo titular). Al cliente se le bloquea
  la solicitud en el formulario ("Ya tenés un préstamo vigente con
  Préstamos Balas. Terminá de pagarlo y después podés pedir otro.");
  en Aprobación, al dueño se le muestra un aviso rojo con el código
  y el saldo restante, pero NO se le bloquea: él aprueba a mano.
- **Progresión, solo si paga a tiempo** (>= 85% de cuotas a tiempo,
  el umbral de Bueno del historial): a los 6 meses desde su primer
  préstamo el tope sube a Bs 2.500 (el monto final depende de la
  aprobación de Yamal); a los 8 meses el nivel pasa a Bueno (5,5%,
  tope Bs 5.000). Si se atrasa, no progresa y el tope queda en
  Bs 700. Los clientes actuales no se tocan: sus préstamos y
  condiciones quedan como están; la progresión se calcula desde su
  historial ya registrado.
- Dónde se ve: la calculadora (escribiendo el carnet muestra el tope
  actual y lo aplica como límite duro), el formulario (muestra la
  etapa debajo del carnet y bloquea al armar la solicitud),
  Aprobación (etapa y aviso de préstamo vigente al pegar la
  solicitud), el historial del dueño (etapa y tope al abrir el
  nombre del cliente) y la consulta del cliente (su tope actual).
- La lógica vive en `public/index.html`, en el bloque autocontenido
  de las funciones `pb*` (`pbTopePara`, `pbPrestamoVigente`,
  `pbEvaluarSolicitud`), probado en `test/reglas-credito.test.js`.
  No se toca nada de códigos, firmas, recibos, comprobantes, fotos
  ni sincronización.

## QR de pago y WhatsApp del negocio (decisión de Yamal, 2026-12-07)

Antes, el panel del dueño dejaba cambiar el QR de pago y el número
de WhatsApp, pero el cambio solo vivía en el navegador de esa visita:
el QR ni siquiera se guardaba (era solo una vista previa en memoria)
y el número se perdía al recargar. Los clientes seguían viendo el QR
y el número viejos. Ahora los dos se guardan en el servidor y la
página los muestra a todos automáticamente:

- **QR de pago.** En el panel ("Ajuste del negocio — Cambiar el QR
  de pago") el dueño sube la imagen del QR nuevo y pone su fecha de
  vencimiento. La página la achica (máx. 1200 px, JPEG 0.8) y la sube
  a `POST /api/qr-pago`; el archivo queda en `qr-pago/qr-pago.jpg`
  (un solo archivo vigente, junto a la base, dentro del volumen).
  `GET /api/qr-pago` lo sirve a todos; `DELETE /api/qr-pago` lo
  borra cuando el dueño toca "Restaurar QR oficial". La versión del
  QR queda en la config (`qrVersion`); si el QR del servidor no se
  puede cargar, la página vuelve sola al QR oficial. Si la subida
  falla (sin señal, servidor caído), queda la vista previa de esa
  visita y el dueño lo intenta de nuevo.
- **Números de WhatsApp.** En el panel ("Ajuste del negocio —
  WhatsApp del negocio") el dueño ve la lista, agrega números
  (máximo 5) y quita el que ya no usa; "Restaurar número oficial"
  vuelve al +1 775 400 8337. Al agregar el primer número, la lista
  parte del oficial (queda primero); el primero de la lista es el
  principal: a él apuntan los botones de envío y de aviso. En
  Contacto se ven todos los números, cada uno con su enlace. Los
  números se guardan en la config del estado (`whatsapp`), así que
  viajan en la sincronización como los códigos y el historial.
- **La config.** Es una colección más del estado (`config`:
  `{ whatsapp: [...], qrVersion: "", qrVence: "", actualizadoEn: "" }`;
  lista vacía y `qrVersion` vacío = los valores oficiales de la
  página). La fusión se queda con la más reciente según
  `actualizadoEn`, así un aparato con la config vieja no tapa la
  nueva. La lógica pura vive en `db.js` (`configVacio`,
  `normalizarConfig`, `fusionarConfig`) y en el bloque autocontenido
  de la página (`pbConfigVacia`, `pbNormalizarConfig`,
  `pbFusionarConfig`); si cambia la forma, hay que cambiar las dos.
  Probado en `test/ajustes-negocio.test.js` (API, fusión y página
  con un arnés de DOM mínimo).
- **Límites.** QR: JPG, PNG, WebP o GIF, máximo 3 MB. Números: 8 a
  15 dígitos, sin repetidos. Sin clave, como el resto de la API (ver
  "Privacidad de la API" abajo).
- **Si el negocio crece y se pasa a Postgres:** la config viaja sola
  con la migración (va dentro del estado), pero el archivo del QR no:
  hay que copiar la carpeta `qr-pago/` al servidor nuevo, igual que
  la carpeta `fotos/`.
- **Regeneración de la página:** estos cambios están en
  `scripts/parchear-pagina.js` (sección 4), así que sobreviven a una
  re-exportación desde el export v25. Ojo: la corrección de las fotos,
  las reglas de crédito, los tramos de tasa por monto, el aviso de
  firma solo del dueño y el mensaje de pago amortizable todavía NO
  están en ese script; si se vuelve a correr desde el export, todo
  eso se pierde y hay que reaplicarlo.

## Correr en local

```bash
cd servidor-sqlite
npm install
npm test        # 219 pruebas: fusión, enlace del dominio, API, fotos de la solicitud, reglas de crédito, tramos de tasa, aviso de firma, vista de cliente, tramos en la calculadora y en la aprobación, garante obligatorio en la primera vez, menú final al pie, respaldo (carga con fusión y config, y el solId no se pierde al fusionar), resguardo contra estado vacío del servidor, guardado manual en el servidor (solo en el pie, al final de todo), botones generales solo al final (Actualizar página; Guardar en servidor y actualizar página), Firmas con firmados sin evento y detalle clicable, resumen "Hoy" del dueño, "Guardado en el servidor ✓" con fecha y hora junto al QR y al WhatsApp, actualización sola cada 30 segundos ("Actualizado solo: fecha y hora"), detalle del cliente con fotos de la solicitud y datos del depósito (caso Kevin PB1-003 / SOL-SB7U9F), lista de Historial con todos los clientes conocidos (también los firmados sin pagos), icono redondo con la foto del cliente, vincular fotos (SOL-XXXXXX) y solId en el enlace de aprobación, subir las fotos de la solicitud desde el teléfono del dueño (caso Rosa María PB1-002: sin SOL, sus 4 fotos solo estaban en el chat de WhatsApp), orden de carga (CAMPOS_SUBIR_DUENO se define antes del primer render, si no el script muere al cargar), y vencimientos de la planilla en ISO para comparar y mostrar fechas (isoDeVenc), y persistencia SQLite
npm start       # sirve en http://localhost:3000, base en datos/
```

Sin base de datos, el servidor igual arranca y sirve la página en modo
local (`/api/salud` dice `"base": false` y `/api/estado` contesta 503).

Para regenerar la página desde un export nuevo de la v25:

```bash
node scripts/parchear-pagina.js [ruta-del-export]
```

El script falla si algún ancla no se encuentra exactamente una vez: así
un cambio en la página original no se parchea a medias.

## Desplegar en Railway (paso a paso)

Yamal ya tiene la cuenta de Railway en Hobby ($5/mes) a nombre de
Yamal Nallar Salvatierra (nallarsy@gmail.com). Falta subir este código
y conectar el dominio.

### 1. Subir el código a GitHub (una vez)

1. Crear un repositorio nuevo en GitHub (por ejemplo
   `prestamos-balas-servidor-sqlite`), vacío.
2. Subir esta carpeta `servidor-sqlite/` como contenido del
   repositorio (todo menos `node_modules/`, `datos/` y `.env`, que ya
   están en `.gitignore`).
3. Cada cambio que se suba a GitHub se despliega solo en Railway.

Sin GitHub también se puede con la línea de comandos de Railway
(`railway login` → `railway init` → `railway up` desde esta carpeta),
pero con GitHub las actualizaciones son más simples.

### 2. Crear el proyecto en Railway

1. En https://railway.com → **New Project → Deploy from GitHub repo**
   → elegir el repositorio.
2. Railway detecta Node.js solo (Nixpacks) y usa `railway.json`:
   arranca con `node server.js` y chequea la salud en `/api/salud`.
   El `package.json` pide Node 22.5 o más nuevo (`engines`), que es
   lo que necesita `node:sqlite`.
3. El primer despliegue puede tardar unos minutos. Cuando diga
   **Active**, abrir la dirección `*.up.railway.app` que da Railway y
   comprobar que se ve la página.

### 3. Agregar el volumen (paso clave, sin esto los datos se pierden)

1. En el servicio web → **Settings → Volumes → New Volume**:
   - Mount Path (dónde se monta): `/data`
   - Size (tamaño): `1` GB (sobra; la base pesa kilobits).
2. En el servicio web → **Variables → New Variable**:
   - `SQLITE_PATH` = `/data/prestamos-balas.db`
3. Redesplegar (Deploy → Redeploy). En los registros (Logs) debe
   salir: `Base SQLite lista en: /data/prestamos-balas.db`
4. Comprobar: abrir `https://<servicio>.up.railway.app/api/salud` →
   debe decir `"base": true`.
5. **Prueba de que el volumen quedó bien:** aprobar un préstamo de
   prueba, redesplegar el servicio (Deploy → Redeploy) y comprobar
   que el código sigue ahí. Si desaparece, el volumen no quedó
   montado: revisar que el Mount Path sea `/data` y que
   `SQLITE_PATH` apunte a `/data/prestamos-balas.db`.

El `PORT` lo pone Railway solo; no hay que definirlo. **No hay que
agregar ningún servicio de base de datos**: la base es el archivo
del volumen.

### 4. Conectar el dominio prestamosbalas.com

1. En el servicio web → **Settings → Networking → Custom Domain** →
   agregar `prestamosbalas.com` y también `www.prestamosbalas.com`.
2. Railway muestra a qué dirección hay que apuntar el dominio
   (algo como `xxxx.up.railway.app`). Anotarla.
3. En **Cloudflare** (cuenta nallarsy@gmail.com, donde está el
   dominio) → **DNS → Add record**:
   - Tipo `CNAME`, nombre `@`, destino: la dirección que dio Railway.
   - Tipo `CNAME`, nombre `www`, destino: la misma dirección.
   - **Primero con el proxy apagado (nube gris, "DNS only")**: así
     Railway puede verificar el dominio y emitir el certificado.
   - TTL: Auto.
4. Esperar unos minutos. En Railway el dominio debe pasar a **Active**
   con el candado. Ahí ya abre `https://prestamosbalas.com`.
5. Si se quiere, después se puede volver a prender el proxy de
   Cloudflare (nube naranja). Si al prenderlo la página deja de
   abrir, se apaga de nuevo y queda en DNS only, que funciona igual.

### 5. Migrar los datos viejos (una vez, 2 minutos)

1. Abrir `https://prestamosbalas.com` **primero en el teléfono de
   Yamal** (el que tiene los códigos PB1-001… y el historial). Al
   abrir, el teléfono sube solo sus datos al servidor.
2. Después abrir la página en la computadora y comprobar que se ven
   los mismos códigos e historial.
3. Probar el circuito completo: aprobar un préstamo de prueba, abrir
   el enlace del dominio en otro teléfono, firmar con el código y
   comprobar que Yamal lo ve firmado en su teléfono.
4. Respaldo extra (por si algo sale mal): en la página vieja, botón
   **Descargar respaldo** (sección Historial) y guardar el JSON. En
   la página nueva se puede cargar con **Cargar respaldo**. Ojo: el
   respaldo que descarga la página vieja no trae las firmas, pero los
   códigos firmados se reconocen igual por su estado "firmado".

### 6. Cuando el dominio esté probado

- Avisar a los clientes que la página ahora es `prestamosbalas.com`.
- El enlace público viejo de Muse se puede dejar como está o
  despublicar (en Muse: quitar el enlace compartido). Mejor
  despublicarlo solo cuando el dominio ya esté probado, para que
  nadie siga entrando por el enlace viejo.

## Costo mensual: cabe en los $5 (confirmado)

Tarifas publicadas de Railway: **vCPU $20/mes, RAM $10/GB/mes,
salida de red $0,05/GB, disco $0,15/GB/mes**. El plan Hobby cuesta
$5/mes e incluye $5 de uso: se paga lo que sea mayor entre la cuota
($5) y el uso real. No es un tope de $5.

| Concepto | Uso estimado (poco tráfico) | Costo |
|---|---|---|
| Web (Node + Express, ~0,2 GB RAM) | Un solo servicio prendido | ~$2,50/mes |
| Volumen 1 GB (la base SQLite) | El disco del volumen | ~$0,15/mes |
| Salida de red | La página pesa 3 MB; aun con 1.000 visitas/mes son ~3 GB | ~$0,15/mes |
| **Uso total estimado** | | **~$2,80/mes** |
| **Factura total** | Mayor entre $5 y el uso | **$5/mes** |

**La cuenta: $2,80 de uso está por debajo de los $5 de crédito, así
que la factura queda en $5 cerrados.** Hay margen: aun con 5.000
visitas al mes el uso sería ~$3,40, todavía por debajo de $5. Con
5 clientes (y con cientos) el costo no cambia: Railway cobra por
tener el servicio prendido, no por cuántos préstamos hay guardados.
La base pesa kilobits; lo que se guarda (códigos, firmas,
comprobantes, historial) no mueve la factura.

Recomendado igual: en Railway, poner un **límite de uso de $10**
(Settings → Usage Limits, mínimo $10). Si se llega al límite, los
servicios se apagan y llega un aviso, así la factura no se dispara
sin que Yamal lo sepa. Y revisar el primer mes en Railway →
**Usage** para ver el número real.

El dominio es aparte: $11,17/año, ya pagado hasta el 3-dic-2027.

## Qué guarda la base de datos

Lo mismo que la página guardaba en cada teléfono, ahora en un solo
lugar para todos: los códigos de aprobación (PB1-001… con monto,
plazo, nivel, tasa guardada y estado), las firmas (qué código se
aceptó y cuándo) y los eventos de firma (nombre, código, fecha y
hora, para el aviso solo del dueño), los comprobantes de pago (con su
huella para no aplicar el mismo dos veces) y el historial de pagos de
cada cliente, más la config del negocio (WhatsApp y QR de pago).
Con 5 clientes son unos pocos registros; la base crece de a poco con
cada préstamo y cada pago.

## Si el negocio crece: pasar a PostgreSQL

SQLite alcanza de sobra para pocos clientes y poco tráfico (un solo
servicio, pocas escrituras por día). Si el negocio crece mucho (muchos
clientes escribiendo a la vez, o más tráfico), conviene la versión
con PostgreSQL, que está en `../servidor/` (ya preparada, con las
mismas pruebas en verde). El cambio es solo la base: la página es la
misma.

Para migrar, dos caminos (el formato del estado es idéntico en las
dos versiones):

1. **Por la página:** en la versión SQLite, Historial → **Descargar
   respaldo** (JSON v5, trae códigos, firmas, eventos de firma,
   comprobantes e historial). En la versión Postgres desplegada,
   Historial → **Cargar respaldo**.
2. **Con el script** (copia exacta por API, sin tocar archivos):
   ```bash
   node scripts/migrar-a-postgres.js https://prestamosbalas.com https://prestamosbalas.com
   ```
   con los dos servidores prendidos (el origen SQLite y el destino
   Postgres). El destino fusiona lo que recibe: nada se pierde ni se
   duplica, y si un código choca, lo renombra y lo avisa.

Después de migrar, el costo pasa a ~$7–9/mes (web + Postgres son dos
servicios prendidos). Esa es la decisión de pagar más solo cuando el
negocio ya lo justifique.

## Decisiones que tiene que tomar Yamal

1. **¿Desplegamos ahora?** Este paquete solo prepara; nada se publicó
   ni se desplegó. Para desplegar hay que seguir los pasos de arriba.
2. **Límite de uso:** poner el tope de $10 en Railway (recomendado).
3. **Enlace viejo de Muse:** despublicarlo cuando el dominio esté
   probado, o dejarlo por ahora.
4. **Privacidad de la API:** la API (`/api/estado`, `/api/foto`,
   `/api/fotos`) no pide clave: cualquiera que encuentre el dominio
   podría leer los datos de los préstamos (nombres, carnets, montos)
   y ver las fotos de una solicitud si adivina su código
   (`SOL-XXXXXX`). Es el mismo modelo de confianza que la página ya
   tiene (el código de dueño 8337 está escrito dentro de la página).
   Si Yamal quiere cerrarlo, las opciones son poner la página detrás
   de Cloudflare Access (solo él entra como dueño) o pedir clave para
   escribir; eso es un cambio aparte, no está en este paquete.
5. **QR y WhatsApp:** si cambia el QR o el número, sigue siendo
   necesario editar el archivo y redesplegar (no quedaron guardados
   en el servidor).

## Archivos

| Archivo | Qué es |
|---|---|
| `server.js` | Servidor Express: sirve la página y la API |
| `db.js` | SQLite (`node:sqlite`) + fusión del estado (sin perder registros) |
| `schema.sql` | Tabla `pb_estado` (el servidor la crea sola) |
| `public/index.html` | La página v25 con los parches (dominio + servidor), idéntica a la versión Postgres |
| `scripts/parchear-pagina.js` | Genera `public/index.html` desde el export v25 |
| `scripts/migrar-a-postgres.js` | Copia el estado a la versión Postgres por API (para cuando el negocio crezca) |
| `test/merge.test.js` | Pruebas de la fusión de datos |
| `test/enlace.test.js` | Pruebas del enlace del dominio |
| `test/servidor.test.js` | Pruebas de la API con base SQLite en memoria |
| `test/sqlite.test.js` | Pruebas de persistencia en archivo (cierre/reapertura, WAL) |
| `test/fotos.test.js` | Pruebas de las fotos de la solicitud (subida, listado, rechazos) |
| `test/solicitud-garante.test.js` | Pruebas del garante obligatorio en la primera vez (bloqueo sin garante, texto de la solicitud) |
| `test/menu-final.test.js` | Pruebas del menú final al pie (mismos enlaces que arriba, dueño solo en modo dueño) |
| `test/respaldo-sync.test.js` | Pruebas del respaldo (descarga con config, carga con fusión y el solId no se pierde al fusionar, respaldo viejo sin config, archivo inválido), del resguardo contra estado vacío del servidor, de los botones generales solo al final de todo (Actualizar página; Guardar en servidor y actualizar página), de la actualización sola cada 30 segundos ("Actualizado solo: fecha y hora") y del "Guardado en el servidor ✓" junto al QR y al WhatsApp |
| `test/firmas-detalle.test.js` | Pruebas de Firmas (firmados sin evento, detalle clicable con historial y fotos, cargar fotos) y del resumen "Hoy" del dueño; del detalle del cliente con fotos de la solicitud y datos del depósito (caso Kevin PB1-003 / SOL-SB7U9F), de la lista de Historial con todos los clientes conocidos (también los firmados sin pagos), del icono redondo con la foto del cliente, de vincular fotos (SOL-XXXXXX) y del solId en el enlace de aprobación; y de subir las fotos de la solicitud desde el teléfono del dueño (caso Rosa María PB1-002: sin SOL, sus 4 fotos solo estaban en el chat de WhatsApp) |
| `railway.json` | Arranque y chequeo de salud para Railway |
| `.env.example` | Variables para correr en local (`SQLITE_PATH`, `FOTOS_DIR`) |
| `package.json` | Dependencias (`express` solo; SQLite viene en Node) y `npm test` / `npm start` |
