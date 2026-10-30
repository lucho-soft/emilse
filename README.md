# Cuentas de la familia

Aplicación chica para llevar el fondo familiar y las cuentas bancarias. Corre en un solo proceso de Node.js y guarda todo en SQLite.

## Requisitos

- Node.js 24 o superior (usa el SQLite que viene con Node, `node:sqlite`, incluida la función de respaldo).
- No hace falta PostgreSQL, MySQL ni otro servicio.

## Arranque

```bash
npm install
npm start
```

El comando escucha en el puerto 3000. La base queda en `familia-emilse.db`, al lado de `app.js`.

La primera vez, si no definiste `AUTH_PASSWORD`, la aplicación genera una contraseña, la muestra una sola vez en la consola y la guarda en `data/clave-inicial.txt`. Borrá ese archivo cuando la anotes. El hash queda en `data/auth.json`.

## Variables de entorno

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP. Por defecto `3000`. |
| `DATABASE_PATH` | Ruta del archivo SQLite. |
| `DATA_DIR` | Carpeta de la contraseña, respaldos de seguridad y cargas temporarias. |
| `AUTH_USERNAME` | Usuario. Por defecto `familia`. |
| `AUTH_PASSWORD` | Contraseña de al menos 8 caracteres. Si está definida, tiene prioridad sobre `data/auth.json`. |
| `COOKIE_SECURE` | `true` cuando el sitio se publica por HTTPS. |
| `TRUST_PROXY` | `true` si hay un proxy reverso delante. |
| `SESSION_TTL_HOURS` | Horas de inactividad antes de cerrar la sesión. Por defecto `12`. El máximo absoluto es 7 días. |
| `APP_TIMEZONE` | Zona para “hoy”. Por defecto `America/Argentina/Buenos_Aires`. |
| `MAX_UPLOAD_MB` | Tamaño máximo para restaurar. Por defecto `32`. |

En un contenedor Linux, el proceso sigue siendo uno solo: `node app.js`. Montá un volumen persistente para la base y para `DATA_DIR`. No hace falta otro contenedor de base de datos.

Ejemplo:

```bash
DATABASE_PATH=/datos/familia-emilse.db \
DATA_DIR=/datos/app \
AUTH_PASSWORD="una frase larga" \
COOKIE_SECURE=true \
node app.js
```

El proceso cierra la base cuando recibe `SIGTERM` o `SIGINT`.

## Qué se conserva del modelo

- El fondo se lleva en dólares, con el tipo de cambio guardado en cada movimiento. No se recalcula si después cambia la cotización.
- Un gasto de Emilse consume primero su saldo disponible. Lo que falta se reparte en partes iguales entre Gerardo, Néstor y Leandro.
- Un gasto del departamento baja el saldo disponible de Gerardo y no sus aportes históricos.
- El cálculo recorre los movimientos por fecha y, si la fecha coincide, por id. Cargar algo con fecha vieja puede cambiar el reparto de lo posterior.
- Los saldos de Galicia, Francés y efectivo se calculan aparte, en pesos. Una transferencia o un ajuste no entra al fondo.
- Los movimientos nuevos de cuentas solo aceptan pesos. Los históricos no se reescriben.

La división de gastos no se redondea a centavos: se mantiene la misma aritmética de punto flotante de antes. La pantalla muestra centavos; el valor guardado es el que usa el cálculo.

## Respaldo y restauración

En Administración, “Descargar respaldo” usa la API de backup de SQLite. Sirve con el modo WAL y no copia el archivo mientras está abierto.

Restaurar pide confirmación, revisa que el archivo sea SQLite y que tenga las tablas necesarias, corre un control de integridad y guarda una copia previa en `DATA_DIR/backups`. Si la restauración falla, vuelve a abrir la base anterior.

Si el proceso se corta a mitad de una restauración y el archivo principal desaparece, al volver a arrancar se recupera la copia `*.previous-*` si está al lado de la base. Si tampoco eso alcanza, reemplazá a mano el archivo con el respaldo de `DATA_DIR/backups`, con la aplicación detenida, y borrá los archivos `-wal` y `-shm` viejos antes de iniciar.

## Pruebas

```bash
npm test
```

Las pruebas usan bases temporales. No escriben en la base familiar.
