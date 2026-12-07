# Fortinet FortiGate

Siga su cortafuegos [FortiGate](https://www.fortinet.com/products/next-generation-firewall)
desde Gladys, por su red local: sepa quién está en casa según los
dispositivos que ve el FortiGate, vigile su procesador, su memoria y sus
sesiones, y reciba un aviso cuando un dispositivo desconocido se une a la red
o cuando el FortiGate deja de responder. Solo lectura: la integración nunca
cambia nada en el FortiGate.

> **Desarrollada sin el hardware: se agradecen los comentarios.** Esta
> integración se ha construido y probado con las respuestas documentadas de la
> API REST de FortiOS (FortiOS 6.x y 7.x), no con un FortiGate real. Si algo
> no funciona como se describe, dígalo en el
> [foro de Gladys](https://community.gladysassistant.com) o en las
> [issues](https://github.com/guim31/gladys-fortinet/issues).

Esta integración no está afiliada a Fortinet. Fortinet, FortiGate y FortiOS
son marcas de Fortinet, Inc.

## Qué necesita

- Gladys Assistant 5.1.0 o posterior.
- Un FortiGate (o FortiWiFi) con FortiOS 6.x o 7.x, accesible desde Gladys
  por su puerto de administración HTTPS.
- El token de un **administrador REST API**, con un perfil de acceso de solo
  lectura.
- Para la presencia: la **detección de dispositivos** activada en las
  interfaces de la LAN (activa por defecto en la LAN de la mayoría de los
  modelos): la integración lee el inventario de dispositivos de FortiOS
  (Dashboard → Assets / Device Inventory).

## Configuración inicial

### Un perfil de acceso de solo lectura

En FortiOS, **System → Admin Profiles → Create New**: póngale un nombre (por
ejemplo `gladys-read`) y ponga todos los permisos en **Read**, o al menos
**System** y **User & Device**. **None** en el resto está bien.

### El administrador REST API

**System → Administrators → Create New → REST API Admin**:

- **Administrator profile**: el perfil de solo lectura de arriba;
- **Trusted Hosts**: la dirección IP de la máquina donde funciona Gladys (por
  ejemplo `192.168.1.20/32`). FortiOS rechaza el token desde cualquier otra
  dirección;
- **Virtual domains** (solo con VDOM): el VDOM que leer.

FortiOS muestra el token de API **una sola vez**, al hacer clic en OK:
cópielo.

### La configuración

En Gladys, **Integraciones → Fortinet FortiGate → Configuración**:

- **Dirección del FortiGate**: su dirección IP local o su nombre de host,
  como `192.168.1.99`. Se usa HTTPS salvo que escriba `http://`. También
  funciona una URL completa con puerto, como `https://192.168.1.99:8443`.
- **Puerto HTTPS**: el puerto de la interfaz de administración
  (`admin-sport`), 443 salvo que lo haya cambiado.
- **Token de API**: el token copiado antes.
- **Aceptar un certificado autofirmado**: márquelo salvo que haya instalado
  un certificado en el que Gladys confíe: un FortiGate sirve su interfaz de
  administración con su propio certificado de fábrica, que Gladys no puede
  verificar.
- **VDOM**: solo con dominios virtuales, el VDOM cuyos dispositivos leer.
  Vacío: el VDOM por defecto del administrador.
- **Intervalo de actualización**: de 10 segundos a 1 minuto (30 segundos por
  defecto).
- **Retraso de salida (minutos)**: vea los sensores de presencia más abajo.
- **Idioma de los nombres**: el idioma de los nombres de dispositivos y
  funciones, fijados al añadir un dispositivo a Gladys.

Después, **Probar la conexión**: lee el FortiGate y muestra su nombre y su
versión de FortiOS, cuántos dispositivos de su inventario están en línea y lo
que el token no puede leer. Abra luego la pestaña **Descubrir**.

## Los dispositivos

Todos los dispositivos son de solo lectura y vienen de la pestaña
**Descubrir**.

### El FortiGate

- **Carga del procesador** y **Memoria usada**, en %;
- **Sesiones activas**: el número de sesiones de la tabla de sesiones;
- **Versión de FortiOS**, con el número de build.

### Sensores de presencia

La pestaña Descubrir muestra el inventario de dispositivos del FortiGate,
primero los que están en línea. Añada los que quiera seguir (sobre todo
teléfonos): cada uno se convierte en un dispositivo con:

- **Presencia**: presente mientras FortiOS ve el dispositivo en línea,
  ausente cuando lleva desconectado más que el **Retraso de salida
  (minutos)** (5 minutos por defecto: un teléfono en reposo deja el Wi-Fi
  unos minutos);
- **Dirección IP** e **Interfaz**: las últimas que indicó FortiOS;
- **Visto por última vez**: cuándo se vio el dispositivo en línea por última
  vez, en hora local. Mientras el dispositivo está presente, avanza en pasos
  de 10 minutos; cuando está ausente, muestra el minuto exacto en que se vio
  por última vez.

Un dispositivo se identifica por su dirección MAC. FortiOS 7.x agrupa las
direcciones de un mismo dispositivo (Wi-Fi y cable, por ejemplo) bajo una
MAC principal: la integración sigue esa. Un teléfono que usa una **dirección
Wi-Fi privada** muestra una MAC distinta por red, y a veces una nueva con el
tiempo: desactive la dirección privada para la red de su casa.

## Panel

Dos widgets:

- **FortiGate**: procesador, memoria y sesiones, luego la versión de FortiOS,
  el modelo y los dispositivos en línea. El ajuste **Mostrar versión, modelo
  y dispositivos en línea** oculta la segunda parte.
- **Dispositivos presentes**: los dispositivos seguidos, primero los
  presentes, con el tiempo desde que se fueron los ausentes. Su ajuste
  **Mostrar** ofrece **Todos los dispositivos seguidos** o **Solo los
  presentes**.

## Escenas

### Disparadores

- **Dispositivo desconocido conectado**: una dirección MAC nunca vista
  aparece en línea en el inventario de dispositivos. La primera lectura
  aprende la red tal como es, sin disparar. Filtro: **Interfaz (vacío:
  cualquiera)** (el nombre que da FortiOS, como `internal`, `lan` o `wifi`).
  Variables: **Dirección MAC**, **Dirección IP**, **Nombre de host**,
  **Interfaz**.
- **FortiGate inaccesible**: el FortiGate ya no responde, dos lecturas
  seguidas (corte de corriente, reinicio, problema de red). Variable:
  **Motivo**. Solo se dispara para un FortiGate que respondía antes, y no por
  un token rechazado.
- **FortiGate accesible de nuevo**: vuelve a responder. Variable: **Corte
  (minutos)**.

### Acciones

- **Quién está en casa (FortiGate)**: lee el FortiGate ahora y devuelve
  **Dispositivos presentes** (cuántos dispositivos seguidos están presentes)
  y **Nombres de los dispositivos presentes** (sus nombres en Gladys,
  separados por comas). Falla cuando no se sigue ningún dispositivo o cuando
  no se puede leer el FortiGate.

### Ideas de escenas

- Cada noche a las 22:00, **Quién está en casa (FortiGate)**, y si
  **Dispositivos presentes** vale 0, armar la alarma.
- **Dispositivo desconocido conectado** en la interfaz de invitados: enviar
  un mensaje con el **Nombre de host** y la **Dirección IP**.
- **FortiGate inaccesible**: poner una luz en rojo, o enviar un mensaje por
  un canal que no dependa de este cortafuegos.

## Con qué frecuencia se lee el FortiGate

Cada lectura hace tres peticiones GET (estado del sistema, uso de recursos,
inventario de dispositivos), al **Intervalo de actualización**. Gladys no
consulta los dispositivos: la integración lee el FortiGate con su propio
temporizador y solo envía los valores que han cambiado (y cada valor de nuevo
cada pocas horas, para que Gladys nunca lo muestre como antiguo). Un token
rechazado solo se vuelve a probar cada 5 minutos, para que la protección de
inicio de sesión de FortiOS no bloquee la dirección de Gladys.

## Solución de problemas

- **El FortiGate no responde**: compruebe la dirección y el **Puerto
  HTTPS**, y que el acceso de administración HTTPS esté activo en la interfaz
  a la que llega Gladys.
- **Certificado rechazado**: marque **Aceptar un certificado autofirmado**.
- **Token rechazado**: el token es incorrecto, o la dirección de Gladys no
  está en los **Trusted Hosts** del administrador REST API (FortiOS responde
  igual en ambos casos).
- **Falta un permiso de lectura**: el perfil de acceso necesita **Read** en
  **System** y **User & Device**. Sin **User & Device**, el FortiGate se lee
  pero la presencia no.
- **No encontrado: compruebe el nombre del VDOM**: el **VDOM** no existe, o el
  administrador no pertenece a él.
- **Ningún dispositivo en la pestaña Descubrir**: active la detección de
  dispositivos en las interfaces de la LAN (Network → Interfaces → la
  interfaz → **Device detection**).

## Límites

- Solo lectura: la integración nunca envía otra cosa que peticiones GET.
- La presencia depende de la detección de dispositivos de FortiOS: un
  dispositivo que nunca pasa por el FortiGate (mismo switch, sin tráfico
  enrutado) puede aparecer desconectado.
- FortiOS 6.0 y 6.2 no tienen indicador «en línea»: un dispositivo cuenta
  como en línea si se vio hace menos de 3 minutos (como en la integración de
  Home Assistant).
- Un solo FortiGate por integración. No se usan FortiManager ni FortiCloud.
- Desarrollada a partir de la documentación de FortiOS y de la
  [integración de Home Assistant](https://www.home-assistant.io/integrations/fortios/),
  sin un FortiGate real.
