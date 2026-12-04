# Trazo

Planificador de proyectos con diagrama de Gantt. Un solo archivo (`index.html`), sin instalar nada y sin internet.

## Usar

Descarga `index.html` y ábrelo con doble clic en tu navegador (Chrome, Edge o Firefox).

## Qué hace

- Tabla de tareas con diagrama de Gantt sincronizado, arrastrar barras para mover o cambiar duración.
- **Calendario laboral:** elige los días que se trabaja y agrega feriados o vacaciones; las fechas se recalculan.
- **Dependencias** entre tareas: fin a inicio, inicio a inicio (`CC`), fin a fin (`FF`) e inicio a fin (`CF`), con espera opcional. Ejemplo: `3, 5CC+2`.
- **Restricciones:** "no empezar antes de" o "debe empezar ese día", y **fecha límite** con marca en el Gantt.
- **Línea base:** guarda el plan de hoy, ve una barra de referencia y la columna **Desvío**.
- Subtareas y grupos con fechas y avance automáticos, hitos, ruta crítica y holgura.
- **Filtros, orden y agrupación** por estado, responsable o prioridad; búsqueda de texto.
- **Columnas a tu medida:** prioridad, holgura, fecha límite, notas, desvío y más.
- **Detalles de cada tarea:** notas, prioridad, restricción y fecha límite (doble clic en el número de fila).
- **Imprimir o guardar como PDF** ajustado a una página.
- Varios proyectos con pantalla de inicio, tema claro u oscuro (claro por defecto) y deshacer/rehacer.

## Formatos

| Formato | Para qué |
|---|---|
| `.csv` | Abrir en Excel o Google Sheets, y volver a importarlo. No guarda el calendario de feriados. |
| `.xml` | Intercambio con MS Project, ProjectLibre y GanttProject (formato XML de MS Project). Incluye calendario, tipos de vínculo, restricciones, notas y línea base. |
| `.json` | Copia completa de Trazo. |

Los archivos `.mpp` de MS Project no se abren directamente: guárdalos antes como XML desde MS Project.

## Tus datos

Los proyectos se guardan automáticamente en el navegador (`localStorage`). Cambiar de navegador, de equipo o de carpeta del archivo no los traslada. Descarga una copia desde **Archivo** para respaldarlos.

## Limitaciones

Sin nivelación de recursos, costos ni tareas periódicas. Un solo calendario por proyecto. La compatibilidad del XML con MS Project no está verificada en el programa original. Imprimir solo funciona en la versión descargada (no dentro del visor de Claude).

## Cuentas y proyectos en la nube

Trazo funciona sin cuenta (los proyectos quedan en el navegador). Con una cuenta, los proyectos se sincronizan con la nube y se abren desde cualquier equipo.

- `worker/index.js`: servidor en Cloudflare Workers con base D1 (registro, entrada, sesiones y sincronización). Las contraseñas se guardan con PBKDF2-SHA256 y las sesiones como hash del token (60 días).
- `public/index.html`: la app que sirve el Worker (copia de `index.html`).
- `wrangler.jsonc`: configuración del Worker. Hay que poner el `database_id` de la base D1.

### Puesta en marcha (una sola vez)

1. En Cloudflare: **Storage & Databases → D1 → Create database**, con el nombre `trazo-db`. Copia su ID en `database_id` de `wrangler.jsonc`.
2. **Workers & Pages → Create → Import a repository** y elige este repositorio. Deploy command: `npx wrangler deploy`.
3. En el Worker `trazo`: **Settings → Domains & Routes → Add → Custom domain** y escribe `trazo.elbunkerservers.com`. Antes hay que borrar el registro CNAME actual de ese subdominio en el DNS, porque lo reemplaza el Worker.

Las tablas se crean solas la primera vez que alguien se registra. Cada cambio en `main` se vuelve a desplegar automáticamente.

## Costos, recursos y más

- **Recursos y costos** (pestaña de la barra): tarifas por hora, moneda y horas por día; costo y horas-hombre por tarea y por grupo; costo fijo por tarea; resumen del proyecto y curva S. En **Responsable** se pueden poner varios nombres separados por coma.
- **Barra de herramientas por pestañas**: Tarea, Vista, Proyecto y Recursos y costos.
- **Unir tareas arrastrando**: desde el círculo al final de una barra del Gantt hasta otra tarea.
- **Duplicar, copiar y pegar** filas (Ctrl+D, Ctrl+C, Ctrl+V) y menú de clic derecho.
- **Plantillas** de proyecto (Construcción, Software, Evento) en el inicio.
- El botón "atrás" del navegador navega entre bienvenida, proyectos y proyecto abierto.
