# PoE2 Ayudante

**En Path of Exile 2, haz Ctrl+C sobre un objeto y un aviso sobre el juego te dice al instante si es mejora para tu personaje.** Es gratis, corre en tu PC y no necesita IA. Si además usas Claude, puede ver tu equipo y tu partida para aconsejarte sin que le mandes capturas.

![Aviso verde: MEJORA](recursos/aviso-mejora.png)
![Aviso amarillo: REVISA](recursos/aviso-revisa.png)
![Aviso rojo: DESECHA](recursos/aviso-desecha.png)

**Solo lee.** No toca el juego, no aprieta teclas por ti y no te pide contraseñas ni el POESESSID.

> **English:** a local PoE2 item checker. Press Ctrl+C on an item and an overlay tells you whether it is an upgrade for your character. It reads Spanish and English game clients, but all messages and docs are in Spanish.

## Instalarlo

Necesitas Windows 10 u 11 y el juego en *ventana* o *ventana sin bordes* (en pantalla completa exclusiva el aviso no se ve).

1. Instala [Node.js](https://nodejs.org) (la versión LTS, con las opciones que trae).
2. Arriba en esta página: **Code → Download ZIP**. Descomprímelo en una carpeta que no vayas a mover. Si usas git, clónalo.
3. Abre el juego con tu personaje y haz **doble clic en `instalar.cmd`**. Si Windows avisa que el archivo viene de internet: *Más información → Ejecutar de todas formas*.

El instalador encuentra el juego y tu personaje, y te guía en lo demás:

- **Tu equipo:** haces Ctrl+C sobre cada pieza que llevas puesta y se guarda sola en su espacio.
- **Con qué pegas:** lo deduce de tu arma. Si es de hechizos, te pregunta si son de rayo, hielo, fuego, caos o físicos.
- **Tu panel (tecla C):** escribes tus resistencias, atributos y espíritu. Puedes saltarlo, pero los veredictos son mejores con esos datos.
- **Los dibujos de los objetos (opcional):** solo hacen falta para que Claude lea tus capturas. Son unos 25 MB.

## Jugar

Haz **doble clic en `vigilar.cmd`** y deja esa ventana abierta. En el juego, Ctrl+C sobre cualquier objeto (del suelo no: del inventario, el alijo o un vendedor):

| Aviso | Qué significa |
|---|---|
| **✔ MEJORA** | Ganas aguante o daño sin perder nada importante |
| **⚠ REVISA** | Ganas de un lado y pierdes de otro (te dice cuánto), es un único, trae algo que no sé medir o todavía no cumples los requisitos |
| **✖ DESECHA** | No le gana a lo que llevas, o no lo puedes usar con tu arma |

También entiende otras cosas:

- **Frascos:** los compara con los tuyos.
- **Viales:** te dice si te sirven con tus resistencias de hoy. Uno de rayo no te da nada si tu rayo ya está en el tope.
- **Joyas:** cuánto daño y aguante te suman en un engarce libre del árbol.
- **Gemas sin tallar:** si ya puedes usarlas y cuánto suben las tuyas.

Con lo demás (orbes, runas, llaves) sale un aviso gris: lo leyó, pero no hay nada que comparar. Si no sale ninguno, el bot no está corriendo o el juego está en pantalla completa exclusiva.

El aviso no le quita el foco al juego, deja pasar los clics y se oculta solo en 7 segundos.

En la ventana de `vigilar.cmd` hay un menú (escribes la letra y Enter):

| Letra | Para qué |
|---|---|
| `e` | Guardar lo que llevas puesto. **Úsalo cada vez que te cambies una pieza**: compara contra lo guardado |
| `p` | Anotar tu panel (tecla C) |
| `r` | Cambiar con qué pegas: hechizos o ataques, y el tipo de daño |
| `b` | Tus pasivas contra tu build: qué te falta, qué tomaste fuera y si te sobran puntos |
| `g` | Las gemas de tu build, con sus soportes y el nivel de gema sin tallar que pide cada uno |
| `i` | Lo que el bot sabe de tu personaje, para compararlo con tu panel |

Algunas cosas se actualizan solas: tu nivel y tus pasivas (del log del juego), tu propia pieza cuando la mejoras con un orbe o una runa y la copias de nuevo, y las resistencias que pierdes al entrar a un acto nuevo.

## Usar tu build

1. En [poe.ninja](https://poe.ninja) abre el personaje que quieres seguir y descarga su archivo **`.build`**. También sirve uno del Planificador de builds del juego.
2. Déjalo en **Descargas**. El programa toma siempre el más nuevo; para cambiar de build, baja otro.
3. En el menú, `b` compara tus pasivas y `g` muestra las gemas.

Los veredictos de objetos no dependen del `.build`: se calculan con tu personaje de verdad.

## Con Claude (opcional)

Si tienes [Claude Code](https://claude.com/claude-code), abre esta carpeta y aprueba el servidor `poe2` la primera vez (`instalar.cmd` deja lista la conexión). Con Claude abierto ahí, el aviso funciona sin `vigilar.cmd`. Después le hablas normal:

- «Voy a copiar todo lo que llevo puesto, guárdalo»
- «¿Me sirve esto?» (después de un Ctrl+C)
- «¿Cómo quedan mis resistencias con este anillo?»
- «Compara mis pasivas con la build» o «mi build es de ataques con lanza»

**También puedes pegarle una captura de tu alijo** y preguntarle «¿qué tengo aquí y qué me sirve?». El programa reconoce cada objeto por su dibujo y le da a Claude la lista con el nombre en español, cuántos hay, en qué casilla están y qué hace cada orbe o runa. Así no tiene que adivinar mirando la imagen.

- Sirven el alijo, la bolsa y las tiendas. Muestra la ventana completa y saca el mouse, porque lo que quede tapado no se lee. Las pestañas especiales, sin cuadrícula, tampoco.
- Recuerda la última captura de cada pestaña: dile cuál es («esta es la pestaña 2»).
- Del equipo reconoce la base, no los modificadores: para esos, Ctrl+C.
- Si no bajaste los dibujos al instalar: `npm run iconos`.

<details>
<summary>Herramientas que ve Claude</summary>

| Herramienta | Para qué |
|---|---|
| `ultimo_item_copiado` | Últimos objetos copiados, con lo que tienes puesto en ese espacio |
| `veredicto` | MEJORA / REVISA / DESECHA (la misma regla del aviso) |
| `modo_guardar_equipo` | Guarda como puesto todo lo que copies durante unos minutos |
| `guardar_equipado` / `quitar_equipado` | Marca o quita una pieza |
| `mi_equipo` | Equipo guardado y qué espacios faltan |
| `anotar_panel` | Resistencias, atributos y espíritu de tu panel (tecla C) |
| `configurar_perfil` | Hechizos o ataques, y el tipo de daño |
| `comparar_resistencias` | Cómo quedarías con un objeto copiado |
| `comparar_pasivas` / `gemas_build` | Tu personaje contra el archivo `.build` |
| `leer_captura` | Los objetos de una captura del alijo, la bolsa o una tienda. Sin captura, lo último que se leyó |
| `estado_actual` | Personaje, zona, muertes y eventos recientes |

</details>

## Cómo lo calcula

Arma tu personaje con tu nivel, tus pasivas, tu equipo guardado y tu panel, y mira cuánto cambia con la pieza nueva:

- **Aguante:** vida y escudo de energía contra una mezcla de daño físico, elemental y de caos, contando armadura, evasión, bloqueo y resistencias. Lo que pasa de 75% vale un poco, porque cada acto terminado baja las elementales 10%.
- **Daño de hechizos:** «más daño» multiplica; «daño aumentado» se suma a lo que ya da tu árbol, así que rinde menos. También daño extra, velocidad de lanzamiento, crítico y niveles de gema.
- **Daño de ataques:** el daño por segundo del arma, más lo que agregan anillos y guantes, velocidad de ataque, crítico y las pasivas de tu clase de arma. Un arma de otra clase se desecha, porque tus habilidades no se usan con ella.
- **Espíritu:** solo pesa si te deja con menos de lo que usan tus gemas.

La vida y el escudo calculados coincidieron con el panel real de una Hechicera en los niveles 26, 29 y 31. El aguante y el daño son estimaciones para comparar piezas entre sí, no cifras exactas. La parte de ataques es nueva y se ha probado menos.

**No mide** efectos de únicos, modificadores con condiciones («mientras...», «si has...»), maná, precisión, absorción de vida, esbirros ni soportes. Cuando un objeto trae algo útil que no sabe medir, dice REVISA en vez de DESECHA.

## Privacidad

Todo lo tuyo queda en tu PC, en la carpeta `data/`, que no se sube a git. El programa lee solo esto:

- **El portapapeles:** solo toma texto que parece un objeto del juego; lo demás que copies se ignora.
- **`Client.txt`,** el log que el juego escribe en tu PC: nivel, zona, muertes, pasivas y quién está en tu grupo. El chat se ignora.
- **El archivo `.build`** que tú descargas.
- **Las capturas que le pegues a Claude**, si le pides leerlas. No mira tu pantalla por su cuenta.

Al instalar se bajan las librerías del programa, el árbol de pasivas y, si quieres, los dibujos de los objetos; después no se conecta a internet. Si usas Claude, lo que consultes con él sí va a Claude, como en cualquier conversación.

## Ajustes avanzados

`instalar.cmd` se puede abrir de nuevo cuando quieras. Para actualizar el programa, descomprime el ZIP nuevo sobre la misma carpeta (o `git pull`): lo tuyo queda en `data/` y no se toca.

También hay variables de entorno, que mandan sobre lo guardado:

| Variable | Para qué |
|---|---|
| `POE2_NOTIFY` | `overlay` (por defecto), `toast` (notificación de Windows), `ambos` u `off` |
| `POE2_CLIENT_LOG` | Ruta de `Client.txt`, si no lo encuentra solo |
| `POE2_CHARACTER` | Tu personaje, si juegas con varios |
| `POE2_BUILD` | Un `.build` fijo, en vez del más nuevo |
| `POE2_BUILD_DIRS` | Dónde buscar el `.build` (carpetas separadas por `;`) |
| `POE2_DATA_DIR` | Dónde guardar tus datos |

## Para programadores

TypeScript directo en Node 23.6 o más nuevo, sin compilar. El único paquete en uso es el SDK de MCP (y `zod`), y solo para la parte de Claude.

```powershell
npm install
npm test           # pruebas
npm run check      # tipos
npm run smoke      # levanta el servidor MCP y llama a las herramientas
npm run arbol      # baja de nuevo el árbol de pasivas (después de un parche)
npm run iconos     # baja de nuevo los dibujos y nombres de los objetos (después de un parche)
npm run glosario   # regenera los nombres en español y los niveles de las gemas (después de un parche)
```

`node scripts/cli.ts` tiene las mismas funciones desde la terminal. Lo central está en [`src/stats.ts`](src/stats.ts) (leer modificadores), [`src/power.ts`](src/power.ts) (aguante y daño) y [`src/verdict.ts`](src/verdict.ts) (la decisión). Las capturas se leen en [`src/stash.ts`](src/stash.ts), con comparación de imágenes común y corriente, sin IA.

**Límites conocidos:** el log mezcla las pasivas de todos tus personajes y no dice si una se tomó con punto normal o de set de armas; el `.build` no guarda qué atributo se eligió en los nodos «Atributo»; las joyas que ya tienes en el árbol no se cuentan; un orbe normal, uno superior y uno perfecto tienen el mismo dibujo, así que en una captura se nombran los que ya pueden salirte por tu nivel.

## Créditos

- Nombres en español ([`recursos/GLOSARIO.md`](recursos/GLOSARIO.md)): los de las pasivas, de [poe2db.tw](https://poe2db.tw/sp/); los de las gemas y su nivel, de [RePoE](https://repoe-fork.github.io/poe2/).
- Árbol de pasivas: se baja al instalar desde [HivemindOverlord/poe2-mcp](https://github.com/HivemindOverlord/poe2-mcp). No se incluye aquí.
- Dibujos y nombres de los objetos: se bajan, si quieres, desde [RePoE](https://repoe-fork.github.io/poe2/). No se incluyen aquí.
- Precisión de los monstruos por nivel: [ExileDB](https://exiledb.com/tools/defence).

El código tiene licencia [MIT](LICENSE). Este proyecto no está afiliado a Grinding Gear Games ni respaldado por ellos; Path of Exile 2 y los nombres de sus objetos, pasivas y habilidades son de Grinding Gear Games.
