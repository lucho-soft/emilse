Sistema de administración para aportes y gastos de Emilse y el departamento Arenales.

Requisitos:
- Node.js 22+ (se utiliza el módulo nativo `node:sqlite`).

Comandos:
- `npm start`: inicia el servidor en el puerto 3000 por defecto.

Endpoints principales:
- `/` panel de consulta de actores.
- `/admin` panel administrador para registrar ingresos, egresos, transferencias y ajustes.

La base SQLite se guarda en `data/emilse.sqlite` y se crea automáticamente con actores y cuentas predeterminadas.
