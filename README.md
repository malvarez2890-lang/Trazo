# Trazo

Planificador de proyectos con diagrama de Gantt. Un solo archivo (`index.html`), sin instalar nada y sin internet.

## Usar

Descarga `index.html` y ábrelo con doble clic en tu navegador (Chrome, Edge o Firefox).

## Qué hace

- Tabla de tareas con diagrama de Gantt sincronizado.
- Duración en días laborables (lunes a viernes), fechas calculadas automáticamente.
- Dependencias entre tareas (fin a inicio, con espera opcional), por ejemplo `3, 5+2`.
- Subtareas y grupos con fechas y avance automáticos, e hitos.
- Ruta crítica y holgura de cada tarea.
- Arrastrar barras para mover tareas o cambiar su duración.
- Varios proyectos, con pantalla de inicio.
- Tema claro y oscuro (claro por defecto).
- Deshacer y rehacer.

## Formatos

| Formato | Para qué |
|---|---|
| `.csv` | Abrir en Excel o Google Sheets, y volver a importarlo. |
| `.xml` | Intercambio con MS Project, ProjectLibre y GanttProject (formato XML de MS Project). |
| `.json` | Copia completa de Trazo. |

Los archivos `.mpp` de MS Project no se abren directamente: guárdalos antes como XML desde MS Project.

## Tus datos

Los proyectos se guardan automáticamente en el navegador (`localStorage`). Cambiar de navegador, de equipo o de carpeta del archivo no los traslada. Descarga una copia desde **Archivo** para respaldarlos.

## Limitaciones

Solo dependencias de tipo fin a inicio. Sin líneas base, nivelación de recursos ni calendarios con feriados. La compatibilidad del XML con MS Project no está verificada en el programa original.
