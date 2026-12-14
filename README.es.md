# Token-chan

[English](README.md) · [Русский](README.ru.md) · Español · [日本語](README.ja.md) · [中文](README.zh.md)

<p align="center">
  <img src="docs/token-chan.gif" width="560" alt="Token-chan: una chica neko rosa animada, dibujada con caracteres de la terminal">
</p>
<p align="center"><sub>Dibujada por el propio código del plugin, cuadro por cuadro, como la muestra la terminal.</sub></p>

Un plugin para Claude Code: una chica neko kawaii que vive sobre la línea de
entrada y te ayuda a gastar menos tokens. Te avisa cuando una sesión se vuelve
pesada o cuando la caché de prompts se enfrió, compacta la conversación antes
de que la caché caduque allí donde Claude Code no lo hace solo, y te muestra
cuánto ahorró compactar, con un gráfico.

Está dibujada con los propios caracteres de la terminal y animada. **Habla
cinco idiomas: inglés por defecto, y también ruso, español, japonés y chino.**
Para que hable español, escribe una vez `/token-chan lang es`: recordará tu
elección entre sesiones. O en el menú: «≡ Menu» → «☼ Settings» y luego la
fila «Language: EN», hasta que muestre «Idioma: ES». Para volver al inglés:
`/token-chan lang en`; al ruso: `/token-chan lang ru`; al japonés:
`/token-chan lang ja`; al chino: `/token-chan lang zh`. Abajo, los botones se
muestran en español.

## Instalación

En la línea de entrada de una sesión de Claude Code:

```
/plugin install token-chan --marketplace Zeddo/token-chan
```

Responde `y` para agregar el marketplace y luego elige dónde instalarla: para ti
en todos los proyectos, o para un solo proyecto. Lo mismo desde una terminal,
en una línea:

```
claude plugin install token-chan --marketplace Zeddo/token-chan
```

Necesitas:

- **Claude Code 2.1.275 o posterior.**
- **Python 3**, solo para las estadísticas por días, las páginas
  Herramientas, Skills y Todas las sesiones y la línea de gasto del gráfico.
  Todo lo demás funciona sin él.
- **Para japonés y chino, una fuente de terminal con caracteres CJK.** Casi
  todos los sistemas ya tienen una; ella cuenta esos caracteres como dos
  celdas de ancho, igual que los dibuja la terminal.

**Su dibujo.** Ella elige cómo dibujarse según la terminal: seis puntos por
celda (caracteres sextantes) en WezTerm, Windows Terminal, Alacritty, kitty,
Ghostty y foot; medias celdas en la consola clásica de Windows, Tabby,
VS Code y cualquier terminal que no conoce. Si ves cuadritos en vez de una
chica, escribe `/token-chan blocks`; `/token-chan fine` pide los puntos, y
`/token-chan auto` le devuelve la elección. Donde las celdas son más bajas
que en WezTerm (Windows Terminal, Alacritty), ocupa una o dos filas más y
conserva sus proporciones.

**Terminales.** Probada en Windows en WezTerm, Windows Terminal, Alacritty, la
consola clásica, Tabby y VS Code. Las demás todavía no se probaron: si en la
tuya se ve mal,
[abre un issue](https://github.com/Zeddo/token-chan/issues) con una captura y
el nombre de la terminal. Ahí también van deseos y errores.

**La aplicación de escritorio.** En la aplicación de Claude (la pestaña Code)
es un dibujo que se mueve solo: se balancea, parpadea, mueve una oreja, agita
la cola, su pelo brilla y a su lado suben corazones, con cualquiera de sus
skins. Si el sistema pide menos movimiento, se queda quieta. En el teléfono
muestra solo sus palabras.

### Actualizar

Las versiones nuevas salen aquí, en GitHub. Los marketplaces de terceros, como
este, no se actualizan solos por defecto.

**Para que se actualice sola**, activa la actualización automática una vez: en
una sesión, escribe `/plugin`, abre la pestaña **Marketplaces**, elige
`token-chan` y activa auto-update. Así, una versión nueva llega en unos diez
minutos después de tu primer mensaje en una sesión y se aplica tras
`/reload-plugins` o el siguiente inicio de Claude Code
([Keep plugins updated](https://code.claude.com/docs/en/plugins/install.md#keep-plugins-updated)).

**Para actualizar a mano**, en una terminal:

```
claude plugin marketplace update token-chan
claude plugin update token-chan@token-chan
```

Luego reinicia Claude Code.

## Cómo usarla

Aparece sola cuando tiene algo que decir y se esconde a los pocos segundos,
contando los últimos en voz alta. `/token-chan` la llama en cualquier momento
con el siguiente consejo.

Debajo de su mensaje hay una fila de botones. **Haz clic en un botón o escribe
su número con la línea de entrada vacía.** La pista debajo de los botones dice
qué números funcionan en ese momento.

- **El 1 es siempre «≡ Menú» y el 2 siempre «× Cerrar»**, en cualquier
  idioma. Lo que ofrece el mensaje viene después: «⇣ Compactar», «♡ Agente»
  (hacer un agente), «Consejo →» (siguiente consejo), «Hace falta, shh» (esta
  sesión tiene que ser larga, deja de avisarme).

### El menú

«≡ Menú» abre su menú en el lugar de su mensaje, junto a su dibujo:

```
── ♡ menú › ajustes ────────────
  ≡ Estadísticas ▸
▶ ☼ Ajustes ▾
  │ Skin: neko  ◀
  │ Vista: completa
  │ Cinta: ↓
  │ Aviso: normal
  │ Idioma: ES
  │ Caché: compactar
  × Cerrar
↑ ↓ elegir · Enter abrir · Esc atrás
```

- **La línea de arriba muestra dónde estás**, por ejemplo
  `── ♡ menú › estadísticas › 30 días`.
- **«◀» marca dónde estás.** Con la línea de entrada vacía, ↑ y ↓ lo mueven,
  Enter abre una rama o pulsa la fila, y Esc o ← suben un paso: de una hoja a
  su rama, y de ahí de vuelta a su mensaje. Mientras Claude responde, Esc
  sigue siendo de Claude Code y detiene la respuesta; ← sigue subiendo.
  También puedes hacer clic en su franja (o pulsar ctrl+x tab) y recorrerla
  con las mismas teclas.
- **Cada fila es un botón**: haz clic en ella en la terminal, en la app de
  escritorio o en VS Code. «↑», «↓», «Enter abrir» y «Esc atrás» en la fila de
  la pista también son botones. En la app de escritorio, en VS Code y en el
  móvil hay un botón «← Atrás» debajo del menú.
- **Solo está abierta la rama en la que estás**, así que el menú no es más
  alto que su dibujo. Una rama más larga se desplaza: «↑» o «↓» en el borde de
  la lista dice que hay más.
- **Una estadística** (Sesión, 7, 14 o 30 días, ♡ Ahorro, Herramientas,
  Skills, Todas las sesiones) se abre en el lugar del menú, con el camino
  arriba. «← Atrás» (número 1), Esc o ← vuelven al menú donde estabas; su fila
  de pista también lo dice: `↑ números 1–2 con la entrada vacía · Esc/← atrás`.
  Si detrás no hay un mensaje suyo (abriste la estadística con un comando), al
  salir del menú ella se cierra.
- `/token-chan menu` abre el menú al instante, y `/token-chan settings` lo
  abre en los ajustes.

```
♡ menú
├ ≡ Estadísticas
│ ├ Sesión · 7 · 14 · 30 días
│ ├ ♡ Ahorro (el gráfico)
│ └ Herramientas · Skills · Todas las sesiones (30 días)
├ ☼ Ajustes
│ └ skin · vista · cinta · aviso · idioma · caché
└ × Cerrar
```

### Ajustes

Cada ajuste es una fila de «☼ Ajustes»; cada pulsación (Enter o un clic) lo
pasa al siguiente valor ahí mismo, en el menú, y ella lo recuerda entre
sesiones. Con «◀» sobre «Aviso» o «Caché», una nota al lado dice qué
significa el valor.

| Fila | Qué cambia |
| --- | --- |
| «Skin» | colores: `neko` rosa y blanco, `term` fósforo verde, `sakura` azul noche, `cyber` neón, `theme` tu tema de Claude Code |
| «Vista» | el dibujo completo, o `mini`: se asoma por el borde junto a unas pocas filas |
| «Cinta» | su mensaje línea por línea (↓) o como una sola fila corrida (→) |
| «Aviso» | desde qué tamaño de sesión avisa: estricto 100 mil, normal 150 mil, suave 250 mil tokens |
| «Idioma» | su idioma, por turno: inglés («Language: EN»), ruso («Язык: RU»), español («Idioma: ES»), japonés («言語: JA») o chino («语言: ZH») |
| «Caché» | mientras no estás: `compactar` la conversación (por defecto) o mantener la caché caliente (`calentar`) con sus pings, que cuestan un poco cada uno |

Lo que ya dijo se queda como estaba; el menú cambia al instante y su siguiente
mensaje llega en el idioma nuevo.

## Qué hace

- **Sesión pesada.** Desde 150 mil tokens de contexto (ver «Aviso») te lo dice,
  como mucho una vez cada 45 minutos, y ofrece hacer un agente para el trabajo
  rutinario.
- **Caché fría.** Tras una pausa más larga que la vida de la caché de prompts,
  con 80 mil tokens o más en el contexto, te dice cuánto costará el próximo
  mensaje y sugiere `/compact` o una sesión nueva.
- **Consejo del día.** Una vez al día, uno de seis consejos por turno: `/clear`
  entre tareas, `/compact`, las pausas y la caché, subagentes, un modelo más
  barato, agentes y bots.
- **Una palabra al modelo.** Desde 100 mil tokens, a Claude se le pide que
  también cuide el contexto: delegar la lectura pesada y nunca leer archivos
  grandes enteros.
- **Compactar antes de que se enfríe la caché.** Te alejas de una conversación
  de 100 mil tokens o más y la caché de prompts de una hora está por caducar;
  una vez caducada, el próximo mensaje vuelve a pagar toda la conversación.
  Claude Code compacta solo una conversación larga mientras no estás (su idle
  compaction: activada por defecto, desde 200 mil tokens o lo que diga
  `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`), y ella se lo deja; si un minuto
  antes de que caduque la caché todavía no lo hizo, compacta ella. Donde no lo
  hará (idle compaction o la compactación automática apagadas, una
  conversación entre sus 100 mil y el umbral de Claude Code, o un Claude Code
  anterior a 2.1.314 que no obtiene sus feature flags: `DISABLE_TELEMETRY`,
  `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, Bedrock, Vertex y similares),
  ella compacta la conversación tres minutos antes de que caduque la caché,
  mientras leerla todavía es barato. Cuando vuelves, te cuenta quién compactó,
  con el tamaño de antes y de después. Nunca mientras Claude responde, trabaja
  un agente o te espera una pregunta; una vez por pausa, nunca los dos; nunca
  con la caché de cinco minutos. Su propia compactación, apagada para una
  sesión: `/token-chan nocompact`; la de Claude Code tiene su propio
  interruptor, «Idle compaction» en `/config`.
- **Mantener la caché caliente en su lugar (apagado por defecto).** Con
  «Caché: calentar» en los ajustes, o `/token-chan warm`, no deja que la caché
  se enfríe mientras no estás: 12 minutos antes de que caduque envía a la
  conversación un ping corto suyo que pide una respuesta de una palabra. Es una
  petición real a la conversación: lee la conversación de la caché al precio
  barato, y la caché vive una hora más. Como mucho tres pings seguidos (unas
  tres horas); después la conversación se compacta como arriba. Nunca
  mientras Claude responde, trabaja un agente o te espera una pregunta. Cada
  ping cuesta dinero o límites del plan (leer la conversación de la caché:
  unos $0.03 por 150 mil tokens en Opus 5.5) y añade un intercambio corto a la
  conversación. Cuando vuelves, te dice cuántos pings hubo, cuánto costaron y
  cuánto habría costado reescribir la conversación; «♡ Ahorro» cuenta la
  diferencia, y los pings a los que no volviste a tiempo, como puro gasto.
  Para apagarlo: `/token-chan nowarm`.
- **Un botón «⇣ Compactar»** en sus avisos de sesión pesada y de caché fría. Si
  lo pulsas mientras Claude responde, compacta en cuanto termina la respuesta.
- **Lo que guarda cada resumen.** Quien sea que compacte (tu `/compact`, Claude
  Code en su umbral o mientras no estás, incluido el resumen que escribe por
  adelantado, o ella misma), al resumen se le pide guardar tus decisiones y por
  qué, las rutas de los archivos, las tareas abiertas y el próximo paso, lo que
  pediste recordar o evitar, las cifras exactas y los comandos. Tus propias
  palabras después de `/compact` van primero.
- **Lo que ahorró compactar.** «≡ Menú» → Estadísticas → «♡ Ahorro» (o
  `/token-chan saved`): los dólares y tokens que ahorró compactar antes de que se enfriara
  la caché, lo suyo (su «⇣ Compactar» incluido) y lo de Claude Code mientras
  no estabas, y sus pings menos lo que costaron, en la sesión, hoy, 7 y 30
  días y en total; también una fila
  «Ahorro» en las estadísticas de la sesión y de los días. Una estimación a
  precios de la API (`tools/prices.json`, cotejado con la lista de precios de
  Anthropic), no una factura.
- **Un gráfico de eso.** Sobre esa tabla, un gráfico de líneas en puntos
  braille de los últimos 30 días como totales acumulados: en gris lo que
  habrías gastado sin compactar, en su color lo que sí gastaste; el hueco
  punteado entre las líneas es lo que ahorró compactar. En el teléfono se
  omite.
- **Lo que las herramientas meten al chat.** «≡ Menú» → Estadísticas →
  «Herramientas» (o `/token-chan tools`; `/token-chan tools 7` para 7 días):
  en 30 días, las herramientas cuyos resultados más llenaron la conversación,
  con sus llamadas, los `~` tokens y la parte de llamadas que fallaron; una
  herramienta que falla una llamada de cada diez queda marcada. Una
  herramienta MCP va bajo el nombre de su servidor. Debajo, una línea sobre
  qué hacer con la mayor.
- **Lo que hicieron las skills.** «Skills» (`/token-chan skills`): las skills
  que más trabajaron, cuántas veces se lanzó cada una (por ti o por Claude),
  los pasos y los ≈ $ del trabajo hecho mientras estaba activa; cuántas skills
  le lista Claude Code al modelo en cada inicio y cuánto cuesta esa lista;
  cuántas de ellas no se lanzaron ni una vez en ese tiempo.
- **Cómo fueron todas las sesiones.** «Todas las sesiones»
  (`/token-chan sessions`): sesiones y ≈ $ (y por día), cuánto del contexto se
  leyó barato de la caché y cuánto lee cada mensaje tuyo, los pasos de Claude
  por mensaje, las cachés frías reescritas y lo que costaron, las
  compactaciones por tipo (automáticas, sin ti, tuyas) y lo que quitaron, la
  parte de los agentes (subagentes) en el gasto y su tipo más activo, los
  modelos por gasto y la tendencia frente a los 30 días anteriores. Debajo,
  una línea sobre lo que más cuesta.
- **Qué es estimado ahí.** Los registros no guardan tokens por herramienta,
  así que una `~` ante los tokens son los caracteres del resultado divididos
  entre 3,5, y una imagen cuenta como 5000 caracteres. Los tokens de la lista
  de skills también son sus caracteres entre 3,5. Los pasos y ≈ $ de una skill
  son las respuestas que Claude Code marca como trabajo de esa skill. Todos
  los ≈ $ son a precios de la API, no una factura. Si en ese tiempo no hubo
  nada de eso, la página dice que todavía no hay nada.
- **Neko mimi mode.** Después de una compactación muestra sus patitas y amasa.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `/token-chan` | el siguiente consejo |
| `/token-chan menu` | su menú, abierto al instante |
| `/token-chan settings` | su menú, abierto en los ajustes |
| `/token-chan stats` | las estadísticas de esta sesión |
| `/token-chan days 30` | estadísticas de los últimos días, según los registros de sesiones |
| `/token-chan saved` | lo que ahorró compactar: lo suyo y lo de Claude Code mientras no estabas |
| `/token-chan tools`, `skills`, `sessions` | lo que las herramientas meten al chat, lo que hicieron las skills, cómo fueron todas las sesiones: en 30 días o en los días indicados (`/token-chan tools 7`) |
| `/token-chan chart`, `/token-chan chart 14` | el gráfico de ahorro de 30 días o de los días indicados (de 2 a 365) |
| `/token-chan nocompact`, `/token-chan autocompact` | que ella deje o vuelva a compactar antes de que se enfríe la caché, en esta sesión |
| `/token-chan warm`, `/token-chan nowarm` | mientras no estás, mantener la caché caliente con sus pings (cada uno cuesta un poco) o compactar como antes (por defecto); se recuerda entre sesiones |
| `/token-chan limit 200 100` | avisar de una sesión pesada desde 200 mil tokens y de una caché fría desde 100 mil |
| `/token-chan lang es`, `lang ru`, `lang ja`, `lang zh`, `lang en` | su idioma, recordado entre sesiones; `/token-chan lang` solo dice en cuál habla |
| `/token-chan neko`, `term`, `sakura`, `cyber`, `theme` | skin |
| `/token-chan mini`, `/token-chan full` | tamaño |
| `/token-chan fine`, `/token-chan blocks`, `/token-chan auto` | estilo del dibujo: seis puntos por celda, medias celdas, o según la terminal (por defecto) |
| `/token-chan hide` | ocultarla |
| `/token-chan big`, `/token-chan stale` | ejemplos de los dos avisos |
| `/token-chan tour` | todas sus etapas por turno, con cifras inventadas |
| `/token-chan nyan` | neko mimi mode |
| `/token-chan photo` | comprueba si la terminal dibuja imágenes reales |

## Privacidad

No envía nada a ninguna parte: ni cuenta, ni correo, ni analíticas. Las cifras
de la sesión vienen del propio Claude Code. Las cifras de los días vienen de
los registros de sesiones en tu propia computadora: las lee `tools/scan.py` y
se guardan en `data/` dentro de la carpeta del plugin. El escaneo guarda solo
nombres (de herramientas, skills, tipos de agentes y modelos), cantidades,
tamaños y horas; nunca el texto de un mensaje, el contenido de un archivo,
rutas ni títulos de sesiones, y el id de una sesión solo como un hash corto.
Sus ajustes y su ahorro se quedan en el almacenamiento local de Claude Code.

## Pruebas

```
claude plugin test token-chan
```

- `tests/compact.test.ts` ejecuta la compactación con un reloj simulado: sin
  esperar una hora. Comprueba que ella deja la conversación a Claude Code
  donde actuará su idle compaction y la compacta ella un minuto antes del
  final si no lo hizo, que la compacta ella misma donde no (apagada, por
  debajo del umbral o un Claude Code antiguo sin sus feature flags), que
  nunca compactan los dos, que la idle compaction de Claude Code guarda su
  lista y se cuenta en «♡ Ahorro», los precios por modelo, y sus pings:
  apagados por defecto, uno por ventana de caché y como mucho tres seguidos,
  nunca con alguien ocupado, y contados por lo que cuestan y ahorran.
- `tests/chart.test.ts` comprueba el gráfico braille y lo dibuja sobre
  «♡ Ahorro» en cada superficie.
- `tests/navigation.test.ts` recorre su menú: los números de su mensaje, el
  menú que se abre donde se dejó, ↑ ↓ Enter y Esc (con los botones de la fila
  de la pista, porque el kit de pruebas no pulsa teclas), el acordeón, los
  ajustes que cambian en su sitio, una estadística y la vuelta con el cursor
  guardado, la ventana con sus marcas «↑»/«↓», una ventana angosta y el tamaño
  mini, los clics en el escritorio y en el móvil, los comandos `menu` y
  `settings`, y que la página, el cursor y el ajuste del mapa de una versión
  anterior se ignoran.
- `tests/i18n.test.ts` comprueba sus cinco idiomas: inglés por defecto, el
  cambio con el comando y con el botón, cada palabra en los cinco, y que cada
  traducción cabe en los anchos de su franja; en japonés y en chino dibuja la
  franja a 80 y a 160 columnas, recorre su mensaje, el menú, las
  estadísticas y los ajustes, y comprueba que nada se sale de la ventana.
- `tests/width.test.ts` comprueba cómo se mide el texto: un carácter japonés o
  chino ocupa dos celdas, nada se corta por la mitad, y sus iconos (×, ☼ y
  los ▶ ▸ ▾ del menú) ocupan una celda cada uno.
- `tests/terminal.test.ts` comprueba cómo reconoce la terminal por su
  entorno, qué dibujo elige en cada una, que tu propia elección manda y que
  `auto` se la devuelve, que en celdas más bajas conserva sus proporciones y
  nunca se sale de la ventana, y que su menú no es más alto que su dibujo.
- `tests/portrait.test.ts` comprueba su dibujo en la aplicación de
  escritorio: cada consejo, tamaño y skin cabe en lo que la aplicación acepta,
  cada parte que se mueve (ojos, oreja, patitas, cola, pelo, lo que sube) está
  ahí y se queda quieta cuando se pide menos movimiento, y solo el escritorio
  dibuja la imagen.
- `tests/pages.test.ts` comprueba las páginas Herramientas, Skills y Todas las
  sesiones con un `ledger.json` inventado: sus cifras, que cada fila cabe en
  la franja en los cinco idiomas, el camino hasta ellas por el menú y de
  vuelta, los comandos, y que con un `ledger.json` de antes del escaneo nuevo
  las páginas dicen que todavía no hay nada.

El escáner se comprueba a sí mismo con un registro inventado en una carpeta
temporal (no lee ningún registro tuyo):

```
python tools/scan.py --self-test
```

Los tres archivos de pruebas más antiguos (compact, chart, navigation) la
ejecutan en ruso, el idioma en que se escribieron.

## Créditos

La onda de color viene de
[rainbow-spinner](https://github.com/Wizard1209/rainbow-spinner): el mismo paso
por un anillo de colores, aquí en rosa pastel y blanco.

## Licencia

MIT
