<div align="center">
  <img src="../../assets/icons/icon.png" alt="DSH Switch" width="88" height="88" />
  <h1>DSH Switch</h1>
  <p><strong>Modo oficial para el trabajo diario, modo parcheado bajo demanda — lanzador dual y herramienta de recuperación para DeepSeek Harness en Windows</strong></p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases"><img src="https://img.shields.io/github/v/release/tacitkiln/dsh-switch?display_name=tag&style=flat&color=2F81F7" alt="Release" height="20" /></a>
    <a href="https://github.com/tacitkiln/dsh-switch/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/tacitkiln/dsh-switch/ci.yml?branch=main&style=flat&label=CI" alt="CI" height="20" /></a>
    <img src="https://img.shields.io/badge/Windows-x64-30363D?style=flat" alt="Windows x64" height="20" />
    <a href="../../LICENSE"><img src="https://img.shields.io/github/license/tacitkiln/dsh-switch?style=flat&color=30363D" alt="MIT License" height="20" /></a>
  </p>

  <p>
    <a href="../../README.md">English</a> ·
    <a href="./README.zh-CN.md">简体中文</a> ·
    <a href="./README.fr.md">Français</a> ·
    <a href="./README.ru.md">Русский</a> ·
    <strong>Español</strong>
  </p>

  <p>
    <a href="https://github.com/tacitkiln/dsh-switch/releases/latest"><img src="https://img.shields.io/badge/Descargar-Windows%20x64-2F81F7?style=for-the-badge" alt="Descargar" height="28" /></a>
    &nbsp;
    <a href="#quick-start"><img src="https://img.shields.io/badge/Inicio%20r%C3%A1pido-3%20Pasos-24292F?style=for-the-badge" alt="Inicio rápido" height="28" /></a>
  </p>

  <br />

  <p>
    <img src="../assets/screenshot-home.png" alt="Pantalla principal de DSH Switch" width="440" />
  </p>
</div>

---

## ¿Por qué DSH Switch?

Si utilizas [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness) en Windows, es probable que te enfrentes a un dilema habitual:

- **Para el trabajo diario necesitas protecciones completas**: al trabajar con repositorios reales o archivos importantes, quieres mantener las políticas de seguridad oficiales, los límites de aprobación y las actualizaciones normales.
- **En sesiones puntuales quieres mayor flexibilidad**: por ejemplo, instalar una extensión comunitaria como `dsh-purge` para conjuntos de reglas personalizados, escritura creativa, NSFW o experimentos sin restricciones por defecto.

El problema es que **parchear la instalación directamente suele ser todo o nada**:

1. **Las protecciones quedan rebajadas todo el tiempo**: incluso cuando vuelves al trabajo diario, el cliente sigue ejecutándose con límites reducidos.
2. **Volver a una versión oficial limpia resulta pesado**: al haberse alterado el archivo original, probar el cliente oficial o actualizar suele requerir limpieza manual o reinstalación.
3. **Las actualizaciones de DSH pueden romper el parche en silencio**: cuando DSH se actualiza automáticamente, cuesta saber si falló el propio DSH o si el parche dejó de coincidir.

**DSH Switch mantiene estrictamente separados el modo oficial y el modo parcheado para cambiar bajo demanda sin contaminar tu instalación.**

- Pulsa **DSH oficial** para el trabajo diario: ejecuta tu archivo oficial intacto con las protecciones y actualizaciones oficiales activas.
- Pulsa **DSH parcheado** cuando quieras usar tu extensión local: prepara y verifica una imagen aislada en una caché separada, pausa las actualizaciones automáticas y te permite volver atrás con un clic.
- Pulsa **Recuperación de emergencia** en cualquier momento para restaurar limpiamente el modo oficial.
- **Tu configuración personal no se toca**: elijas el modo que elijas, DSH Switch solo cambia el estado de la extensión de parche gestionada y su canal de actualizaciones. Tus **espacios de trabajo, historial de conversaciones, otros plugins y preferencias personales permanecen intactos**.

> **Alcance del proyecto**: DSH Switch es una herramienta comunitaria independiente de código abierto para la aplicación de escritorio [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) en Windows, sin afiliación con DeepSeek AI. **No incluye ni distribuye parches ni extensiones de terceros**.

---

## Comparación de modos

| Aspecto | Modo oficial (Official DSH) | Modo parcheado (Patched DSH) |
|---|---|---|
| **Ideal para** | Desarrollo diario, archivos importantes, actualizaciones oficiales | Reglas personalizadas, creación / NSFW, pruebas de extensiones |
| **Archivo oficial de DSH** | Se ejecuta directamente y queda protegido frente a sobrescrituras | Se mantiene intacto; se ejecuta una imagen aislada en caché |
| **Protecciones y extensión gestionada** | Extensión de parche desactivada; valores oficiales restaurados | Extensión compatible instalada localmente activada (con tu usuario) |
| **Actualización automática de DSH** | Activada con normalidad | Pausada automáticamente para evitar conflictos con la imagen |
| **Tus datos y demás ajustes** | Intactos (espacios de trabajo, chats, otros plugins, preferencias) | Intactos (espacios de trabajo, chats, otros plugins, preferencias) |

---

## Capacidades principales

- **Cambio en un clic y cierre automático opcional**  
  Pantalla principal directa (DSH oficial / DSH parcheado / Recuperación de emergencia) y opción para cerrar Switch automáticamente tras un inicio verificado.
- **Comprobación previa de 8 puntos (fail-closed)**  
  Verifica el estado de los archivos, la procedencia del archivo oficial, la identidad del host, la extensión, la integridad de la imagen, el perfil, el canal de actualización y los procesos de DSH. Si algo no cuadra, se detiene y explica por qué.
- **Informe de compatibilidad y desvíos**  
  En **Herramientas** puedes consultar las extensiones detectadas (nivel 1 para la familia `dsh-purge`) y qué parches no coincidieron tras una actualización de DSH.
- **Doble capa de recuperación**  
  Botón **Recuperación de emergencia** integrado y guía de recuperación sin conexión en 5 idiomas dentro de la carpeta de instalación.
- **Exportación de diagnóstico anonimizada**  
  Genera un ZIP redactado para depuración (sin conversaciones, archivos personales ni rutas privadas).
- **5 idiomas integrados y desinstalación segura**  
  Interfaz, mensajes de error, instalador NSIS y guía sin conexión en **English, 简体中文, Français, Русский y Español**. El desinstalador comprueba DSH y restaura el modo oficial si es necesario antes de eliminar únicamente los archivos de Switch.

<details>
<summary><strong>Vista previa: pestaña Herramientas (8 comprobaciones, almacenamiento y compatibilidad)</strong></summary>
<br />
<p align="center">
  <img src="../assets/screenshot-tools.png" alt="Herramientas y verificación de DSH Switch" width="420" />
</p>
</details>

---

<a id="quick-start"></a>
## Inicio rápido en 3 pasos

### Paso 1: Descargar

Descarga la última versión desde [GitHub Releases](https://github.com/tacitkiln/dsh-switch/releases/latest) (solo **Windows 10/11 x64**):

| Paquete | Descripción |
|---|---|
| `DSH-Switch-Setup-1.0.0-win-x64.exe` | **Instalador (recomendado)** — instalación por usuario, accesos directos automáticos, sin permisos de administrador |
| `DSH-Switch-1.0.0-win-x64-portable.zip` | **Versión portable** — extrae en cualquier carpeta local y ejecuta directamente |

> **Sobre Windows SmartScreen**  
> Al tratarse de un proyecto independiente sin certificado comercial de firma de código, Windows SmartScreen puede mostrar un aviso de «editor desconocido» la primera vez. Puedes verificar la descarga con `SHA256SUMS.txt` en PowerShell:
>
> ```powershell
> Get-FileHash .\DSH-Switch-Setup-1.0.0-win-x64.exe -Algorithm SHA256
> ```

### Paso 2: Confirmar la ubicación de DSH

Abre **DSH Switch**; detectará automáticamente la instalación estándar de DSH. Si lo instalaste en otra ruta, selecciónala en **Ajustes → Examinar y seleccionar DSH…**.

### Paso 3: Elegir modo y esperar la verificación de inicio

- Trabajo diario: pulsa **DSH oficial**.
- Modo con extensión: asegúrate de tener una extensión compatible instalada en DSH y pulsa **DSH parcheado**.
- Restaurar: pulsa **Recuperación de emergencia**.

> **Tiempo de inicio habitual (tenlo en cuenta)**  
> **DSH Switch no es un acceso directo instantáneo de 0,5 segundos: un inicio normal tarda entre 10 y 15 segundos** (y algo más en la primera preparación de la imagen parcheada o tras actualizar DSH/extensión).  
> Ese tiempo se emplea en cuatro comprobaciones esenciales: confirmar que no quedan procesos previos de DSH → completar la verificación de 8 puntos → cambiar de forma segura el diseño aislado → iniciar DSH y esperar un acuse real de arranque verificado.

---

## Preguntas frecuentes

<details>
<summary><strong>¿Cambiar de modo afecta a mi historial de chats, espacios de trabajo u otros plugins?</strong></summary>

No. En funcionamiento normal, DSH Switch solo activa o desactiva la extensión de parche gestionada y ajusta el canal de actualización correspondiente. Tus espacios de trabajo, historial de conversaciones, demás plugins y preferencias personales quedan intactos.
</details>

<details>
<summary><strong>¿Por qué tarda 10–15 segundos en abrir en lugar de ser instantáneo?</strong></summary>

Un acceso directo normal ejecuta el binario sin comprobar integridad ni bloqueos. DSH Switch verifica bloqueos exclusivos, realiza los 8 controles de integridad, aplica el cambio aislado y confirma que DSH arrancó correctamente en el modo elegido. Si las versiones no cambian, reutiliza la imagen en caché ya verificada.
</details>

<details>
<summary><strong>¿Tengo que seguir haciendo copias manuales de <code>app.asar</code>?</strong></summary>

No. El archivo oficial verificado se conserva en una bóveda protegida y la carpeta de instalación incluye una guía de recuperación sin conexión como respaldo manual.
</details>

<details>
<summary><strong>¿Cómo actualizo DSH de forma segura a una nueva versión oficial?</strong></summary>

Cambia primero a **DSH oficial** (donde las actualizaciones automáticas están habilitadas), deja que DSH se actualice y ciérralo. La próxima vez que abras el modo parcheado, Switch detectará la nueva versión, reconstruirá una imagen aislada limpia y mostrará la compatibilidad en **Herramientas**.
</details>

<details>
<summary><strong>¿DSH Switch envía telemetría o se conecta a internet en segundo plano?</strong></summary>

No. Cero telemetría y sin conexiones en segundo plano. La única petición de red ocurre cuando pulsas manualmente **Buscar actualizaciones** en Ajustes (API de GitHub Releases).
</details>

---

## Límites de seguridad

- **Sin elevación de privilegios**: instalación, cambio de modo y desinstalación se ejecutan con permisos de usuario estándar (sin avisos UAC).
- **Sin telemetría**: no se recopilan estadísticas ni datos personales.
- **Límite claro con extensiones**: al elegir **DSH parcheado**, el código de tu extensión local se ejecuta con los permisos de tu cuenta de usuario. Instala solo extensiones de confianza.
- **Reporte de vulnerabilidades**: no abras issues públicos; sigue [SECURITY.md](../../SECURITY.md) mediante GitHub Private Vulnerability Reporting.

---

## Compilar y verificar desde el código fuente

Requisitos: **Windows x64**, **Node.js 22+** y **.NET Framework 4.x (`csc.exe`)** incluido en Windows.

```powershell
npm ci
npm run check
npm run test:unit
npm run test:shell
npm run build:win
npm run test:artifact
```

---

## Licencia

Publicado bajo la [Licencia MIT](../../LICENSE).
