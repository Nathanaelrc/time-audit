# Time Audit

Aplicación de escritorio local para registrar tiempo por cliente y tarea. Tauri v2 + React + TypeScript + Tailwind CSS + Lucide; SQLite mediante el plugin oficial SQL. No usa servidores, servicios cloud, IndexedDB ni localStorage para guardar trabajo o el temporizador.

## 1. Inicialización

### Ejecutar este proyecto

Requisitos: Node.js 22.18+ y npm, Rust estable 1.90+ y herramientas nativas del sistema operativo.

Linux (Ubuntu/Debian):

```bash
sudo apt-get update
sudo apt-get install -y build-essential pkg-config libssl-dev \
  libgtk-3-dev libwebkit2gtk-4.1-dev librsvg2-dev patchelf rpm
```

Fedora:

```bash
sudo dnf install gcc gcc-c++ make pkgconf-pkg-config openssl-devel \
  gtk3-devel webkit2gtk4.1-devel librsvg2-devel patchelf rpm-build
```

Windows: instala Rust con toolchain MSVC, Visual Studio Build Tools con **Desktop development with C++**, Windows SDK y Microsoft Edge WebView2 Runtime. Los instaladores configurados pueden descargar WebView2 si falta; una instalación completamente offline requiere el runtime preinstalado.

```bash
cd time-audit
npm ci
npm run tauri dev
```

`npm run dev` por sí solo abre únicamente Vite: el navegador muestra un error explícito, porque no tiene SQLite ni los diálogos nativos de Tauri. No existe un backend de demostración ni un fallback en memoria.

### Comandos equivalentes para inicializar desde cero

Estos comandos explican la inicialización; **no los ejecutes sobre la carpeta entregada**:

```bash
npm create vite@latest time-audit -- --template react-ts
cd time-audit
npm install
npm install -D typescript@latest @tauri-apps/cli@^2 vitest
npm install @tauri-apps/api@^2 lucide-react tailwindcss @tailwindcss/vite
npm install xlsx@https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz
npm pkg set 'scripts.tauri=tauri' 'scripts.test=vitest run'
npm run tauri init -- --ci --app-name "Time Audit" \
  --window-title "Time Audit" --frontend-dist ../dist \
  --dev-url http://localhost:1420 \
  --before-dev-command "npm run dev" --before-build-command "npm run build"
npm run tauri add sql
npm run tauri add dialog
npm run tauri add fs
npm run tauri add single-instance
cd src-tauri
cargo add tauri-plugin-sql --features sqlite
cd ..
```

Después aplica los archivos entregados. Vite ya genera los tsconfig adecuados para React; el proyecto activa `strict`, `erasableSyntaxOnly` y resolución `bundler`. `tsc -b` comprueba tipos y Vite genera los archivos en `dist`; no se emite JavaScript adicional desde TypeScript.

SheetJS se instala desde su distribución oficial, no desde el paquete antiguo del registro npm. El lockfile fija dependencias e integridad. El plugin single-instance impide dos ventanas independientes compitiendo por el mismo cronómetro; SQLite también impone una única sesión activa.

## 2. Esquema SQLite y migraciones

El SQL completo está en [001_initial.sql](src-tauri/migrations/001_initial.sql).

| Tabla | Contenido e invariantes |
| --- | --- |
| `clients` | Nombre, color `#RRGGBB`, metas `weekly_goal` / `monthly_goal` opcionales positivas y bandera de archivo. |
| `tasks` | Categorías por cliente, nombre y archivo; `UNIQUE(id, client_id)` permite verificar la pertenencia de la tarea. |
| `time_entries` | Inicio y fin UTC en milisegundos, notas, origen, fechas de creación/edición y duración generada `end_ms - start_ms`. Fin estrictamente posterior al inicio. |
| `timer_sessions` | Cliente, tarea y notas; estado running/paused/completed, inicio, segmento activo, transición y duración acumulada. Índice único parcial para una sola sesión no completada. |
| `timer_segments` | Intervalos trabajados entre cada inicio/reanudación y pausa/detención. |
| `settings` | Preferencias de idioma (`es`/`en`) y tema, persistentes en SQLite. |

Las claves foráneas usan `ON DELETE RESTRICT`; la clave compuesta `(task_id, client_id)` evita registrar una tarea de otro cliente. Hay índices por cliente/tarea, rango temporal y sesión. SQLx activa las claves foráneas en cada conexión SQLite; no se depende de ejecutar un `PRAGMA` en una sola conexión de su pool.

### Migración automática

[lib.rs](src-tauri/src/lib.rs) registra la migración versión 1 con `tauri_plugin_sql::Builder::add_migrations`. [tauri.conf.json](src-tauri/tauri.conf.json) precarga `sqlite:time-audit.db`; `Database.load()` en [db.ts](src/db.ts) permite al frontend usarla. El plugin ejecuta las migraciones en transacción y registra versiones/checksums en `_sqlx_migrations`.

La versión 2, [002_language.sql](src-tauri/migrations/002_language.sql), agrega el idioma español como preferencia inicial y valida las opciones `es` y `en`, sin modificar la migración original, el tema existente ni los registros.

Para evolucionar el esquema, agrega otro archivo y otra `Migration` con versión creciente. **No modifiques una migración ya distribuida**, pues invalidarías su checksum. Haz una copia de seguridad antes de actualizar.

La base vive en el directorio **AppConfig**, fuera de la caché del WebView:

- Linux: `$XDG_CONFIG_HOME/com.timeaudit.desktop/time-audit.db`, normalmente `~/.config/com.timeaudit.desktop/time-audit.db`.
- Windows: `%APPDATA%\com.timeaudit.desktop\time-audit.db`.

Limpiar la caché del navegador/WebView no borra los registros. Eliminar manualmente ese directorio sí los elimina. Para respaldar o trasladar los datos, cierra completamente la aplicación y copia su directorio de configuración, incluyendo archivos auxiliares SQLite si existen. No cambies el identificador al actualizar: cambiarlo cambia la ruta de datos. La base no está cifrada; protégela con los permisos y el cifrado del sistema operativo.

### Temporizador resistente a cierres

1. **Iniciar** persiste inmediatamente una sesión con su instante UTC.
2. **Pausar** cierra el segmento y acumula solamente su duración.
3. **Reanudar** persiste el inicio del siguiente segmento.
4. **Finalizar** ejecuta un único `UPDATE`. Un trigger cierra el segmento activo y publica todos los segmentos en `time_entries` dentro de la misma transacción.
5. Si falla la escritura, se revierte toda la transición: no queda una sesión detenida con registros perdidos.

Las pausas no aparecen como horas trabajadas en el calendario. Por eso una sesión con pausas produce varios bloques, no un intervalo continuo falso. Los segmentos pausados se conservan antes de detener; los bloques finales aparecen al detener. No se escriben ticks cada segundo.

Cerrar o minimizar **no pausa**: al volver se calcula la diferencia contra el instante persistido. El tiempo con el equipo suspendido también cuenta si la sesión seguía corriendo. No hay un proceso oculto que deba permanecer abierto. Un reloj que retrocede se señala como error y bloquea las transiciones hasta corregirlo; ajustes hacia delante aumentan el tiempo transcurrido.

## 3. Empaquetado

Configuración completa:

- [tauri.conf.json](src-tauri/tauri.conf.json): identificador estable, ventana, CSP, íconos y `bundle.targets: ["deb", "rpm", "nsis", "msi"]`.
- [Cargo.toml](src-tauri/Cargo.toml): Tauri, SQL SQLite, Dialog, FS y single-instance; optimización de tamaño en release.
- [capabilities/default.json](src-tauri/capabilities/default.json): lectura/escritura SQL, diálogo de guardado/confirmación y escritura FS. En Tauri v2 los permisos van en **capabilities**, no en un `allowlist` de Tauri v1.
- [time-audit.svg](public/time-audit.svg): ícono vectorial azul con reloj y verificación, sin sombras ni detalles pequeños y con margen transparente. PNG, ICO e ICNS generados en `src-tauri/icons`.
- [time-audit-logo.svg](public/time-audit-logo.svg) y [time-audit-logo-dark.svg](public/time-audit-logo-dark.svg): logos horizontales transparentes para fondos claros y oscuros. La marca dentro de la aplicación combina el ícono vectorial con texto que hereda la fuente del escritorio.

La aplicación no obtiene acceso general al disco: el diálogo nativo autoriza dinámicamente el archivo elegido y `fs:allow-write-file` permite escribirlo. No se concede un scope de escritura `**`.

Regenerar íconos:

```bash
npm run tauri icon -- public/time-audit.svg
npm run tauri icon -- public/time-audit.svg --png 256 --output src-tauri/icons
```

El mismo diseño se usa en la interfaz y como favicon. Los paquetes Linux incluyen PNG de 32, 64, 128, 256 y 512 px en el tema estándar `hicolor`; Windows usa ICO multirresolución. Ambos conservan transparencia para no imponer un fondo de escritorio. Para instalar el nuevo ícono del lanzador, vuelve a compilar e instalar el paquete correspondiente. Los escritorios pueden conservar temporalmente un ícono anterior en su caché.

En Linux, ejecutar `npm run tauri dev` sin instalar un paquete no registra la aplicación en el menú. En Wayland, el dock también necesita una entrada con el identificador de la ventana (`time-audit`) para mostrar su ícono y nombre, independientemente del logo de la interfaz.

Para registrar una compilación local únicamente para tu usuario, ejecuta desde la raíz del proyecto, después de compilar el binario release:

```bash
desktop-file-install --dir="$HOME/.local/share/applications" \
  --set-key=Exec --set-value="$(pwd)/src-tauri/target/release/time-audit" \
  --set-key=Icon --set-value="$(pwd)/src-tauri/icons/icon.png" \
  src-tauri/linux/time-audit.desktop
update-desktop-database "$HOME/.local/share/applications"
```

La entrada [time-audit.desktop](src-tauri/linux/time-audit.desktop) también identifica la ventana de desarrollo. No modifica SQLite ni el temporizador. Si el dock conserva el ícono genérico, cierra y vuelve a abrir Time Audit. Esta entrada local depende de la ubicación del proyecto; elimínala antes de usar exclusivamente una instalación de paquete para no dejar un acceso local obsoleto.

Compilar **en Linux**:

```bash
npm run tauri build -- --bundles deb,rpm
```

Compilar **en Windows**:

```powershell
npm run tauri build -- --bundles nsis,msi
```

Los targets de ambos sistemas quedan declarados; selecciona los compatibles con el host. No se generan instaladores Windows ejecutando el comando Linux.

Resultados:

```text
src-tauri/target/release/bundle/deb/*.deb
src-tauri/target/release/bundle/rpm/*.rpm
src-tauri/target/release/bundle/nsis/*.exe
src-tauri/target/release/bundle/msi/*.msi
```

Los paquetes Linux dependen de GTK y WebKitGTK instalados en el equipo destino; no incluyen Electron ni un Chromium privado. El `.rpm` generado en Ubuntu no reemplaza las pruebas de instalación en una distribución RPM compatible. Compila Linux en la distribución más antigua que quieras soportar: glibc y bibliotecas nativas establecen la compatibilidad mínima.

### GitHub Actions opcional

[build.yml](.github/workflows/build.yml) compila en Ubuntu 24.04 y Windows, ejecuta tests/lint y sube los instaladores como artifacts. Se activa manualmente o mediante tags `v*`. Sube el proyecto a un repositorio conservando `package-lock.json` y `src-tauri/Cargo.lock`.

```bash
git init
git add .
git commit -m "Initial Time Audit application"
git tag v0.1.0
git push origin main --tags
```

Configura antes el remote `origin` de tu repositorio. El workflow no publica releases ni firma binarios. Para distribución pública, agrega firma Windows con un certificado propio y secretos de Actions; sin firma Windows puede mostrar SmartScreen. No se incluyen certificados ni credenciales.

## 4. Frontend completo y uso

| Archivo | Responsabilidad |
| --- | --- |
| [App.tsx](src/App.tsx) | Navegación lateral, estado, carga SQLite, bloqueo de operaciones concurrentes y errores visibles. |
| [db.ts](src/db.ts) | CRUD parametrizado, recuperación del temporizador y transiciones persistentes. |
| [time.ts](src/time.ts) | Validaciones, duración, fechas locales, clipping, división a medianoche y columnas para solapamientos. |
| [Timer.tsx](src/components/Timer.tsx) | Iniciar, pausar, reanudar y finalizar por cliente/tarea/observaciones. |
| [Calendar.tsx](src/components/Calendar.tsx) | Agenda diaria/semanal de 24 horas, clic en franjas de 30 minutos, bloques editables y alertas de solapamiento. |
| [EntryModal.tsx](src/components/EntryModal.tsx) | Alta/edición/eliminación con fecha, inicio y fin separados, duración calculada y alternativa en horas/minutos. |
| [Clients.tsx](src/components/Clients.tsx) | Crear/editar/archivar/restaurar clientes y tareas, color y metas. |
| [Reports.tsx](src/components/Reports.tsx) | Día/semana/mes/rango personalizado, filtro global por cliente, desglose, cumplimiento y exportación. |
| [export.ts](src/export.ts) | SheetJS, CSV UTF-8 con BOM y diálogos/escritura nativos. |
| [index.css](src/index.css) | Tailwind y estilos de calendario/agenda, modo oscuro. |
| [i18n.ts](src/i18n.ts) | Traducciones tipadas español/inglés, parámetros, contexto de idioma y mensajes de validación. |

### Flujo de uso

1. En **Clientes y tareas**, crea un cliente y al menos una tarea. Las metas semanales y mensuales son independientes y opcionales.
2. Selecciona cliente/tarea en el cronómetro; inicia y pausa tantas veces como necesites, y usa **Finalizar** para guardar los bloques.
3. Haz clic en una franja del calendario o en **Registrar horas**. Selecciona fecha, hora de inicio y hora de fin; la duración se calcula automáticamente. Para cruzar medianoche, activa **Finaliza otro día** e indica la fecha de fin. Como alternativa, selecciona **Duración** e introduce horas y minutos (0 a 59).
4. Haz clic en un bloque para editarlo o eliminarlo. Archivar clientes/tareas conserva los registros históricos; no se permite archivar una asignación con cronómetro activo.
5. En **Reportes de horas**, elige período, fecha y cliente; guarda `.xlsx` o `.csv` mediante el explorador nativo.
6. En la parte inferior de la barra lateral, selecciona **Idioma / Language** (Español o English) y **Tema / Theme** (Claro / Light u Oscuro / Dark). Ambas preferencias son independientes, se guardan en SQLite y se recuperan al reiniciar.

El idioma se aplica a navegación, formularios, avisos y confirmaciones de la aplicación, fechas y números de los reportes, y encabezados/días de exportación. Los nombres de clientes y tareas y las observaciones se mantienen como fueron ingresados. Los controles nativos del sistema y los detalles técnicos de errores externos pueden seguir el idioma del sistema operativo. El tema de sistema de instalaciones anteriores se respeta hasta elegir uno explícito.

El formulario identifica los campos obligatorios, muestra errores de horario y coincidencias antes de guardar, y ofrece **Guardar registro** y **Cancelar**. Los registros nuevos preseleccionan el cliente del filtro activo, o el del cronómetro si no hay filtro, siempre que esté activo. Cuando faltan clientes o tareas, el formulario permite abrir su gestión.

Al editar, los horarios no modificados conservan segundos y milisegundos originales, también durante una hora duplicada por cambio horario. Cambiar entre horario y duración sin modificar sus valores no redondea el intervalo. Los campos horarios editados y los nuevos registros manuales usan precisión de minutos.

Las tarjetas usan bordes sutiles, esquinas de 8 px y no tienen sombras, con espaciado interno compacto. En ventanas amplias el temporizador distribuye reloj, campos y acciones en una fila; en ventanas medianas los campos pasan debajo y en las estrechas las notas ocupan una fila completa. Los mensajes de ayuda y error se muestran aparte, sin comprimir los controles.

Los modos claro y oscuro usan una paleta inspirada en las capturas de VS Code: blanco y gris suave en claro, fondos carbón y paneles gris oscuro en oscuro, con acciones y selecciones azules. Los colores asignados a clientes se conservan en ambos modos. La paleta se define mediante variables CSS en [index.css](src/index.css); el cambio de tema no altera registros ni metas.

La familia tipográfica se detecta al arrancar mediante código nativo:

- **KDE Plasma:** ajuste `General/font` en `kdeglobals`, respetando la prioridad de `XDG_CONFIG_HOME` y `XDG_CONFIG_DIRS`; si no hay una fuente explícita, se usa la configuración GTK del escritorio.
- **GNOME, COSMIC, XFCE y Cinnamon:** ajuste de interfaz `gtk-font-name` expuesto por GTK/XSettings; Pango extrae la familia sin confundirla con el tamaño o estilo.
- **Windows:** `SystemParametersInfoW(SPI_GETNONCLIENTMETRICS)` obtiene la familia de la fuente de interfaz (`lfMessageFont`).

Botones, campos y selectores heredan esa familia. Se mantienen los tamaños y pesos definidos por el diseño; no se descarga ni se impone una tipografía externa. Si la detección falla, el error se registra y se muestra en pantalla, usando `system-ui` como alternativa explícita. Reinicia la aplicación después de cambiar la fuente del escritorio. Estos entornos Linux siguen usando el WebView GTK de Tauri: no es necesario un backend Qt para Plasma.

### Reglas de auditoría y precisión

- Los instantes se guardan como UTC en milisegundos, y se muestran usando la zona horaria del equipo. Cambiar la zona cambia la agrupación visual por día, no la duración.
- Las fechas locales inexistentes por horario de verano se rechazan. Para la hora duplicada al atrasar el reloj, el ingreso manual usa la primera ocurrencia según el sistema; no ofrece un selector de offset. El temporizador sí conserva el instante exacto.
- Los reportes recortan cada intervalo al rango seleccionado. Un trabajo que cruza días genera una fila por día en el reporte/exportación; así las sumas por fecha son correctas.
- Los solapamientos son advertencias, no prohibiciones: se muestran en rojo y el ingreso manual exige confirmación nativa antes de guardarlos. Se suman las duraciones de ambos bloques, sin deduplicarlas silenciosamente.
- La meta semanal se compara con una semana completa de lunes a domingo; la mensual con el mes calendario completo. En día/rango personalizado se muestra tiempo, sin inventar prorrateos.
- Los datos se mantienen en memoria durante la sesión de UI, pero la fuente de verdad y cada cambio son SQLite. No se guardan bloques ficticios al fallar ni se ignoran errores.
- Los nombres históricos reflejan los nombres actuales de sus clientes y tareas; no se generan snapshots de nombres ni un log inmutable de modificaciones. Este MVP permite editar/eliminar: no es un sistema de auditoría forense o de aprobación de nómina.

### Columnas de exportación

En este orden:

Los siguientes nombres corresponden a Español; en English se exportan sus equivalentes, manteniendo las mismas nueve columnas, el orden y los valores numéricos.

```text
Fecha
Día
Cliente
Tarea
Notas
Hora Inicio
Hora Fin
Duración (HH:MM)
Duración Decimal (ej. 1.50)
```

`Duración (HH:MM)` omite segundos, sin redondear hacia arriba. La duración decimal se calcula a partir de todos los milisegundos y se escribe como **número**, no texto: Excel muestra dos decimales (`1.50`) pero conserva precisión para sumatorias. El CSV usa punto decimal, coma como separador y comillas/CRLF; si Excel tiene separador regional distinto, impórtalo como CSV UTF-8 con delimitador coma.

`24:00:00` representa el límite de medianoche de la fecha de esa fila. Notas con saltos de línea y comillas se escapan correctamente. CSV neutraliza texto que pueda ejecutarse como fórmula al abrirse en una hoja de cálculo; XLSX mantiene esas celdas como strings. La exportación no borra ni altera los registros. Cancelar el diálogo no es un error.

### Verificación

```bash
npm test
npm run lint
npm run build
cd src-tauri
cargo fmt --check
cd ..
npm run tauri build -- --bundles deb,rpm   # En Linux
```

Los tests usan SQLite real de Node 22 (sin servidor), en archivos temporales individuales que se limpian al finalizar, y la misma migración que Rust. Cubren restricciones FK, pausas, reapertura de la base, rollback atómico, reloj regresivo, solapamientos, DST, recortes por mes y precisión/forma de XLSX/CSV.

**No se pueden verificar los instaladores Windows desde Linux.** El workflow proporciona la compilación Windows; realiza también una prueba de instalación y uso en un Windows real antes de distribuirlos.

### Referencias oficiales

- [Tauri SQL y migraciones](https://v2.tauri.app/plugin/sql/)
- [Tauri filesystem](https://v2.tauri.app/plugin/file-system/)
- [Tauri dialog](https://v2.tauri.app/plugin/dialog/)
- [Configuración Tauri v2](https://v2.tauri.app/reference/config/)
- [Distribución oficial de SheetJS](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/)
