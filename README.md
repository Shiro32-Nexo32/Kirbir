# Kirby Island

Asistente estilo **Dynamic Island** para **Windows** y **Ubuntu / Linux**: calendario, tareas, música, control del sistema, bandeja de archivos, modos automáticos y control remoto desde el móvil (**Control Kirby**).

- **Web oficial:** https://shiro32-nexo32.github.io/Kirbir/
- **Descarga Windows (v3.0.0):** [Última Release (.exe)](https://github.com/Shiro32-Nexo32/Kirbir/releases/latest)
- **Descarga Ubuntu / Linux:** [Release Linux (.deb / .AppImage)](https://github.com/Shiro32-Nexo32/Kirbir/releases/tag/linux-v2.0.0)

---

## Qué incluye

- **Today:** Calendario de 2 semanas (sincronizable con **Google Calendar** o 100% local), tareas y eventos, Pomodoro, notificaciones y dock de apps rápidas.
- **Modos Automáticos:** Estudio, Gaming, Programar, Chill, Dormir o los tuyos propios (abre/cierra apps, abre webs, lanza Spotify, activa No Molestar y configura el estilo en reposo por modo).
- **Media & Notas Rápidas:** Reproductor en vivo con progreso líquido en la píldora, salida de audio y notas autoguardadas en tarjetas.
- **Bandeja & Carpeta:** Mesita para archivos temporales, explorador de carpeta favorita y envío directo al móvil.
- **Control & Clips:** Wi-Fi, Bluetooth, DND, micrófono, brillo, **Windows Lab** (en Windows) e historial reordenable de portapapeles.
- **Control Kirby (Móvil por Wi-Fi):** Audio por app, gestión de ventanas entre monitores, atajos de YouTube y presentaciones, teclado en vivo, vista de pantalla y transferencia PC ↔ Móvil.
- **Modo Sobremesa / Portátil:** Ahorro real de energía y menor consumo al desenchufar el portátil.

---

## Instalación en Windows

1. Ve a [**Releases**](https://github.com/Shiro32-Nexo32/Kirbir/releases/latest) y descarga **`Kirby.Island.Setup.3.0.0.exe`**.
2. Ejecútalo *(si aparece Windows SmartScreen, pulsa **Más información → Ejecutar de todas formas**)*.
3. *(Opcional)* Para ver notificaciones de Windows y el `%` exacto de descargas del navegador, instala **Python 3**.

Las futuras actualizaciones se descargan y aplican al reiniciar.

---

## Instalación en Ubuntu / Linux

### Opción 1 — Instalador `.deb` (Recomendada)

1. Descarga el archivo **`.deb`** desde [**Release Linux**](https://github.com/Shiro32-Nexo32/Kirbir/releases/tag/linux-v2.0.0).
2. Abre una terminal en la carpeta donde se descargó (por ejemplo `Descargas`) y ejecuta:

```bash
cd ~/Descargas
sudo apt update
sudo apt install ./Kirby*.deb
```

3. Ábrelo desde el menú de aplicaciones buscando **Kirby Island** (o escribiendo `kirby-island` en la terminal).

### Opción 2 — Portable `.AppImage` (sin instalar)

1. Descarga el archivo **`.AppImage`** desde [**Release Linux**](https://github.com/Shiro32-Nexo32/Kirbir/releases/tag/linux-v2.0.0).
2. Dale permiso de ejecución y ábrelo:

```bash
cd ~/Descargas
chmod +x Kirby*.AppImage
./Kirby*.AppImage
```

*(Si Ubuntu 22.04/24.04 indica que falta `libfuse2`, instala primero `sudo apt install libfuse2t64` o `sudo apt install libfuse2`).*

### Utilidades recomendadas en Linux (para que funcione todo)

Para el control de volumen, música, ventanas, Wi-Fi y Bluetooth en Ubuntu:

```bash
sudo apt install -y pulseaudio-utils playerctl wmctrl xdotool network-manager bluez
```

### Ejecutar desde el código fuente (opcional)

```bash
git clone -b linux https://github.com/Shiro32-Nexo32/Kirbir.git
cd Kirbir
npm install
npm start
```

---

## Licencia

MIT · Hecho por [Shiro32-Nexo32](https://github.com/Shiro32-Nexo32).
