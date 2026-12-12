# KIRBY_BIBLE.md — Memoria Completa, Reglas y Hoja de Ruta de Kirby Island

> **Para cualquier agente Antigravity que abra este proyecto en otro PC:**
> Lee este archivo entero antes de proponer cambios o escribir código. Aquí está condensada toda la memoria del proyecto, los gustos estéticos del usuario, lo que NO funciona o está prohibido, la arquitectura real y la hoja de ruta.

---

## 1. Perfil del Usuario y Forma de Comunicarse

- **Idioma:** Español.
- **Estilo de comunicación ("modo cavernícola"):** Respuestas cortas, directas, prácticas y sin tecnicismos innecesarios ni muros de texto. El usuario es estudiante (Ingeniería Informática) y no quiere explicaciones académicas largas; quiere saber qué hace cada botón, qué falta por hacer y qué tiene que pulsar (`↻ Reiniciar` en Ajustes, `git pull`, etc.).
- **Objetivo del proyecto:** Un asistente de escritorio estilo *Dynamic Island* para Windows (inspirado en **Nusa**, **Quiera**, **Isle Notch**, **NotchPixel**) pero **programado y determinista** (sin pagar APIs de IA ni servidores en la nube), con estética **Kirby pixel-art** y control total desde el móvil (**Kirby Mobile**).
- **Uso multi-dispositivo:** El usuario lo usa tanto en **PC de sobremesa** (rendimiento al máximo, múltiples monitores) como en **portátil** (ahorro de batería cuando proceda).

---

## 2. Reglas de Diseño, Estética y UX (MUY IMPORTANTE)

### Qué SÍ quiere el usuario
1. **Estética limpia tipo Nusa / Dynamic Island:**
   - Bordes muy redondeados, tarjetas oscuras suaves, tipografía moderna (`Segoe UI Variable`), contraste limpio, **sin saturar ni apelotonar** todo en una sola pantalla.
   - Modo **Crystal / Liquid Crystal** translúcido disponible además de Neón y Sólido.
   - Botón **👁️ Invisible** en la barra superior para ocultar la isla manualmente cuando ve una serie/peli o juega, además de auto-ocultación en pantalla completa; al pasar el ratón por arriba sigue pudiendo abrirse.
2. **Kirby como protagonista:**
   - Cuando está recogida en reposo, es la bolita de Kirby (`assets/kirby/kirby-idle.gif`) o una barra fina según el modo de acople.
   - Cuando se abre en grande, Kirby queda **fuera a la izquierda** ("como si Kirby hubiera abierto la isla y esperase fuera para cerrarla").
   - Cambia de sprite según el estado: `idle`, `study`, `gaming`, `code`, `chill`, `sleep`, `angry` (procrastinación), `battery` (batería baja), `auch` (respaldo a `angry` en notificaciones).
   - En notificaciones, Kirby hace un balanceo gracioso de lado a lado (`kirbyNotifWave`), **no** saltos feos de arriba a abajo.
3. **Sonidos sutiles:**
   - Sonidos personalizados en `assets/sounds/` (`alert.mp3`, `mode-change.mp3`, `reward.mp3`) a **volumen bajo/suave** para que no destrocen el oído, más un "pum" suave de fondo al interactuar (`audio-fx.js`).
4. **Uso de Pop-ups para cosas amplias:**
   - Si algo necesita espacio para leerse o editarse cómodo, **usa un pop-up independiente** (`BrowserWindow`) en lugar de comprimirlo dentro de la isla:
     - Editor de Modos (`mode-editor.html`)
     - Creador de Tareas/Alarmas (`task-popup.html`)
     - Lector en grande de Tareas/Eventos (`detail-popup.html`)
     - Estadísticas del PC (`stats-popup.html`)
     - QR y URL de Kirby Mobile (`mobile-popup.html`)
5. **Tiempos de apertura/cierre cómodos:**
   - Apertura rápida al pasar el cursor, cierre suave tras ~1.5–2.5s sin cursor encima.
   - **Excepciones donde NO se cierra sola:** mientras el usuario está escribiendo en un input/nota o trabajando en la pestaña **Bandeja & Carpeta** (arrastrando archivos).

### Qué NO hacer (errores del pasado que el usuario odia)
- **NUNCA** poner barras de scroll blancas/feas visibles (`::-webkit-scrollbar` oculto o integrado). Si no cabe algo, usa pestañas, filas limpias o pop-ups.
- **NUNCA** poner flechitas numéricas (`input[type=number]` spinner) de 1 en 1 para el Pomodoro; el usuario escribe los minutos directamente.
- **NUNCA** hardcodear un navegador concreto como constante (aunque use Opera GX): abrir URLs siempre con el **navegador predeterminado del sistema** (`shell.openExternal`). Guardar preferencias en variables configurables, no en constantes fijas.
- **NUNCA** usar `npm install` mientras `electron.exe` esté abierto (provoca `EBUSY` en `default_app.asar`).
- **NUNCA** dejar una consola PowerShell negra abierta permanentemente para lanzar la app: usar `Iniciar Kirby Island.vbs` / acceso directo con `wscript` / inicio automático de Windows.
- **NUNCA** meter cosas de pago o APIs de terceros que requieran suscripción.
- **NUNCA** volver a poner el trackpad táctil de mover el ratón con el dedo en Kirby Mobile (el usuario lo pidió quitar porque spawnear PowerShell por cada movimiento no es fluido).
- **NUNCA** abrir el pop-up del QR al enviar un archivo al móvil desde Kirby (el usuario ya tiene la URL guardada en el móvil).

---

## 3. Arquitectura del Proyecto (`kirby-island`)

### Proceso Principal (`src/main/`)
- **`main.js`**: Núcleo Electron. Ventana principal frameless arriba en el centro, Tray, atajos globales (`Pánico`, `Toggle`), timers de monitorización (procesos inactivos, apps prohibidas, palabras clave como Instagram/TikTok en modo estudio, batería, música Spotify, calendario, recordatorios), IPC handlers, servidor móvil siempre activo al iniciar (`ensureMobileServerStarted()`), y captura de pantalla (`desktopCapturer`) para Kirby Mobile.
- **`store.js`**: Persistencia local en `app.getPath('userData')/kirby-island-data.json` (NO en el repo). Guarda `settings`, `modes`, `quickLaunchApps`, `clipboardVault`, `localEvents`, `fileShelf`, `mobileOutbox`, `pinnedWebs`, `todos`, `reminders`, `quickNote`.
- **`preload.js`**: Expone `window.kirbyAPI` de forma segura (`contextIsolation: true`).
- **`google-oauth.js`** & **`calendar.js`**: Conexión real a Google Calendar vía OAuth2 local (`tokens` en `userData`, fuera del repo). Se descartó Google Drive API porque el usuario ya tiene su carpeta sincronizada en local con Google Drive Desktop.
- **`mobile-remote.js`**: Servidor HTTP local en `0.0.0.0:48920` siempre encendido mientras Kirby esté abierto. Sirve la web móvil de **4 pestañas** (`Audio`, `Apps`, `Navegador`, `Docs`), buscador DuckDuckGo sin API, visor de pantallas en vivo (`GET /api/screen?monitor=N`), cola offline `IndexedDB` para subir archivos cuando el PC vuelva a conectarse, y bandeja persistente `mobileOutbox`.
- **`win-bridge.js`** + scripts nativos Windows:
  - `win-monitor.ps1`: ventana activa, título (para detectar Instagram/TikTok), pantalla completa, procesos con RAM/CPU, batería.
  - `win-audio.ps1`: volumen maestro, mute de micro, volumen por aplicación (PID), dispositivos de salida audio y cambio de dispositivo.
  - `win-media.ps1`: teclas multimedia (`playpause`, `next`, `prev`).
  - `win-apps.ps1`: lista apps instaladas en Windows para el selector visual (en vez de escribir nombres a mano).
  - `win-launch.ps1`: lanza apps y trae al frente ventanas ya abiertas.
  - `win-window-move.ps1`: lista ventanas visibles con `hwnd` + `isForeground`, las trae delante (`focus`), las manda detrás (`back` con `HWND_BOTTOM`), o las mueve maximizadas a `MonitorIndex` (`move`).
  - `win-input.ps1`: envía atajos de teclado (`F`, `K`, `J`, `L`, `M`, `C`, `Alt+Left/Right`, `Ctrl+T/W/R/Tab`) y texto por portapapeles (`type`) al PC desde el móvil.
  - `win-stats.ps1`: CPU, RAM, GPU, temperatura/sensores para el pop-up de estadísticas.
  - `win-notifs.py`: lee notificaciones reales de Windows.

### Interfaz (`src/renderer/`)
- **`index.html`**, **`styles.css`**, **`app.js`**, **`audio-fx.js`**:
  - **5 Subvistas principales** (navegables por los puntitos de abajo o `Tab`):
    1. **Today**: Notificaciones (Kirby + Windows con botón borrar todas), **Dock de Inicio Rápido de Apps** (iconos reales extraídos con `app.getFileIcon`, multi-fila si hay más de 8), **Fecha única** arriba, **Pomodoro mini**, desplegable rápido **⚡ Modos**, **Calendario de 2 semanas** (`semana actual + siguiente`) con marcas visuales en días con eventos/tareas, botón **`↻`** de sincronización Google Calendar, y lista inferior de **tareas/eventos del día seleccionado** (clicables para abrir en pop-up grande).
    2. **Bandeja & Carpeta**: Izquierda = **Mesita** (cuadraditos redondeados con previsualización, mover a carpeta con `→📁`, arrastrar fuera sacando el archivo de la Mesita, botón redondo **`📱`** para enviar **copia** al móvil sin quitarlo de la Mesita ni abrir el QR). Derecha = **Mini Explorador de Carpeta** (ej. `ING INFORMATICA` sincronizada con Drive), con botón `📱` en cada archivo para mandarlo a Kirby Mobile.
    3. **Tareas & Agenda**: Lista de tareas (check para completar con sonido de recompensa + clic en texto para abrir en grande en `detail-popup.html` + botón `📅` para pasar a calendario), Nota rápida auto-guardada, y Agenda & Alarmas (clicables para ver en grande).
    4. **Modos & Smart Clipboard**: Reloj/temporizador grande del modo activo, botones rápidos de modos, **Portapapeles inteligente** (historial de texto e imágenes, buscador, filtros Todo/Img/📌, fijar pines, guardar URLs).
    5. **Ajustes**: Apariencia (Neón / Cristal / Sólido, color), modo de acople, monitor, carpetas de imágenes/sonidos, Google Calendar, Estadísticas PC, botón QR móvil y **↻ Reiniciar**.
  - **Nota importante de Media/Audio:** Controles multimedia integrados en la píldora/vista rápida y pop-up/panel sin romper el diseño compacto.

---

## 4. Funcionalidades de Kirby Mobile (`http://<IP-PC>:48920`)

1. **Pestaña 🔊 Audio**: Play/Pausa/Ant/Sig, volumen general, mute micro, **selector de dispositivos de salida** (cascos/altavoces), **slider de volumen individual por cada app**.
2. **Pestaña 🪟 Apps**: Modos Kirby, Pánico, Suspender, Apagar PC, **lista de ventanas abiertas** (con botón inteligente **`Mandar atrás` / `Traer`** + **`P1` / `P2`...** para mover de monitor) y **lanzador/buscador de apps**.
3. **Pestaña 🌐 Navegador**:
   - Buscador web DuckDuckGo con resultados clicables que abren la URL en el PC + abrir URL directa.
   - Botones de **YouTube / Vídeo** (`F` pantalla completa, `K` play/pausa, `J` -10s, `L` +10s, `M` mute, `C` subtítulos), **Control Presentaciones** (`◀ Anterior`, `Siguiente ▶`, `F5`, `⬛ Negro (B)`, `Esc`) y **Pestañas** (`Atrás`, `Adelante`, `Recargar`, `Nueva`, `Sig. Tab`, `Cerrar`).
   - **Ver Pantalla (Solo lectura)** multi-monitor (`Pantalla 1`, `Pantalla 2`, `↻`, `▶ Auto` cada 2s) + caja para escribir texto en el PC.
4. **Pestaña 📁 Docs**:
   - **Archivos enviados desde Ordenador** (`mobileOutbox`, independiente de la Mesita: **👁️ Ver**, **⬇️ Descargar**, **🗑 Eliminar**; permanecen ahí hasta que se borren desde el móvil).
   - **Subir al PC** con **cola offline `IndexedDB`** (si el PC está apagado y la pestaña está abierta, los guarda y los sube solos cuando Kirby vuelva a estar en línea).
   - **Archivos en la Mesita del PC**.

---

## 5. Estado Reciente y Hoja de Ruta

### Ya implementado (última actualización multi-PC)
- **Lanzadores portables** (`Iniciar Kirby Island.vbs` y `Abrir Kirby Island.bat` sin rutas fijas de usuario, arrancan directo con `node_modules\electron\dist\electron.exe` sin consola negra).
- **Motor PowerShell Persistente (`src/main/win-daemon.ps1`):** un único proceso oculto compila las clases C# (Monitor, Audio, Ventanas, Input) una sola vez al arrancar; acciones como audio (29 ms), ventanas (3–8 ms), teclas y cierre en lote de apps en modos son instantáneas.
- **Ajustes rediseñados + Pop-up completo (`src/renderer/settings-popup.html`):** dentro de la isla solo 4 tarjetas rápidas de 1 clic (`Tema`, `Reposo`, `Sonido`, `Auto-ahorro`) + botón `⚙️ Abrir todos los ajustes` y accesos limpios sin solaparse con los puntitos.
- **Auto-ahorro real en batería:** al desenchufar el cargador activa el plan Ahorro de Windows y espacia los timers (15s monitor / 3s portapapeles); al enchufar vuelve a Equilibrado.
- **Apertura fluida 60fps + Mini-Spotlight (`🔍` / `Ctrl+K`):** curva spring suave sin doble blur ni saltos, entrada deslizada de Kirby y barra de comandos instantánea (calculadora `= ...`, `pomo N`, `vol N`, `brillo N`, modos, apps instaladas, `g ...`, `yt ...`).
- **Fixes clave:** salida **UTF-8** en todos los `.ps1` (sin rombos `` en tildes), generador **QR en JS puro** (`src/main/qr-svg.js`, sin depender de Python), fix de `syncGoogleCalendarEvents()` fuera de `startTimers()`, y truncado de títulos largos en **Media & Control** sin desplazar los controles derechos.
- **Mini-clima** en la barra superior (`src/main/weather.js`, Open-Meteo gratis cada 30 min, clic para refrescar).
- **Control de presentaciones** en Kirby Mobile (`◀`, `▶`, `F5`, `B`, `Esc`).
- **Actividades en vivo (Descargas + Notificaciones Windows):** detector puro Node en `Downloads` (`.crdownload`/`.part`/`.opdownload` con MB en vivo en la píldora y aviso al completarse) + disparo al llegar nuevas notificaciones de Windows, con sonido suave (`playNotifChime` / `playRewardChime`), cambio de expresión y balanceo lateral `kirbyNotifWave`.
- **Arranque 100% interactivo a la primera en portátil (150% DPI):** enganche diferido de `setIgnoreMouseEvents(..., { forward: true })` tras `ready-to-show` y `did-finish-load` sin necesitar pulsar el icono del tray (`^`).
- **Reposo configurable por Modo (`mode-editor.html`):** cada modo puede fijar automáticamente su propio estilo en reposo (`Igual que Ajustes`, `Solo Kirby`, `Línea fina 5px` o `Píldora`), evitando que la píldora moleste en Estudio/Gaming/Programar, con cambio instantáneo en vivo desde **`🏝️ Reposo`** dentro de la isla.
- **Windows Lab (`src/renderer/winlab-popup.html` + `src/main/win-tweak.ps1`):** centro de personalización nativo de Windows 11 sin apps externas (Modo oscuro sistema/apps, transparencias, animaciones, sincronizar color acento, barra de tareas auto-ocultar/alineación/búsqueda/widgets/vista tareas/segundos en reloj, iconos del escritorio, menú contextual clásico, extensiones, archivos ocultos y reiniciar Explorer). Conectado a los **Modos** (con restauración automática al parar) y al **Auto-ahorro real en batería** (Overlay Power Mode + `ESBATTTHRESHOLD 100` en Windows 11 Modern Standby).
- **Gestor Bluetooth (`src/renderer/bluetooth-popup.html` + `src/main/win-bluetooth.ps1`):** lista dispositivos conocidos con estado en vivo (`Conectado`/`Desconectado`), conectar/desconectar audio (`BluetoothSetServiceState`), escaneo bajo demanda de dispositivos cercanos para emparejar, y alerta sonora + píldora en vivo si llega una solicitud Bluetooth de Windows.

### Decisiones / Pendiente
- **IA Local (Ollama) / APIs de IA:** descartado por ahora (no compensa el peso/RAM en portátil frente a tener ChatGPT/Antigravity a mano).
- **PIN / autenticación Wi-Fi en Kirby Mobile:** descartado por preferencia del usuario.
- **Exportar / Importar `.json` en Ajustes:** opcional / baja prioridad.

---

## 6. Reglas de Seguridad y Repositorio

- **NO subir nunca** `kirby-island-data.json`, `google-tokens.json`, `credentials.json` ni datos personales al repositorio Git. Todo dato personal vive en `AppData\Roaming\kirby-island\`.
- En el portátil, para instalar/actualizar sin errores: tener **Git** y **Node.js (LTS)**, cerrar Kirby antes de hacer `git pull`, y ejecutar `npm install` la primera vez.
