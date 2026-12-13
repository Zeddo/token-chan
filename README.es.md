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
elección entre sesiones. O en el menú: «☼ Settings →» y luego el botón
«Language: EN», hasta que muestre «Idioma: ES». Para volver al inglés:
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
- **Python 3**, solo para las estadísticas por días y la línea de gasto del
  gráfico. Todo lo demás funciona sin él.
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

### El menú

```
♡ menú (su mensaje)
├ ≡ Estadísticas
│ ├ Sesión · 7 · 14 · 30 días
│ └ ♡ Ahorro (el gráfico)
├ ☼ Ajustes
│ ├ skin · vista · cinta · aviso · mapa
│ └ idioma
└ consejo · compactar · agente · cerrar
```

- **Los números 1, 2 y 3 nunca cambian**, en ningún idioma. En cada uno de sus
  mensajes, 1 es «≡ Estadísticas →», 2 es «☼ Ajustes →», 3 es «× Cerrar». Lo
  que ofrece el mensaje viene después: «⇣ Compactar», «♡ Agente» (hacer un
  agente), «Consejo →» (siguiente consejo), «Hace falta, shh» (esta sesión
  tiene que ser larga, deja de avisarme).
- **«← Atrás» siempre sube un paso.** De una estadística a la elección de
  estadísticas, y de ahí de vuelta a su mensaje. Si no hay un mensaje detrás
  (abriste la estadística con un comando), ella se cierra.
- **La línea sobre su mensaje muestra dónde estás**, por ejemplo
  `── ♡ menú › estadísticas › 30 días`.
- **A la derecha se abre un mapa del menú** mientras recorres el menú: marca
  dónde estás con «◀» e ilumina el camino hasta allí. Necesita una ventana
  ancha, unas 140 columnas (unas 165 en la página de ajustes); en una más
  angosta, solo la línea de arriba muestra el camino. Para apagarlo:
  Ajustes → «Mapa: sí».

### Ajustes

Cada ajuste es un botón; cada pulsación pasa al siguiente valor, y ella lo
recuerda entre sesiones.

| Botón | Qué cambia |
| --- | --- |
| «Skin» | colores: `neko` rosa y blanco, `term` fósforo verde, `sakura` azul noche, `cyber` neón, `theme` tu tema de Claude Code |
| «Vista» | el dibujo completo, o `mini`: se asoma por el borde junto a unas pocas filas |
| «Cinta» | su mensaje línea por línea (↓) o como una sola fila corrida (→) |
| «Aviso» | desde qué tamaño de sesión avisa: estricto 100 mil, normal 150 mil, suave 250 mil tokens |
| «Mapa» | el mapa del menú a la derecha, sí o no |
| «Idioma» | su idioma, por turno: inglés («Language: EN»), ruso («Язык: RU»), español («Idioma: ES»), japonés («言語: JA») o chino («语言: ZH») |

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
  `CLAUDE_CODE_IDLE_COMPACT_MIN_TOKENS`), y ella se lo deja. Donde no lo hará
  (idle compaction o la compactación automática apagadas, o una conversación
  entre sus 100 mil y el umbral de Claude Code), ella compacta la conversación
  tres minutos antes de que caduque la caché, mientras leerla todavía es
  barato. Cuando vuelves, te cuenta quién compactó, con el tamaño de antes y
  de después. Nunca mientras Claude responde, trabaja un agente o te espera
  una pregunta; una vez por pausa; nunca con la caché de cinco minutos. Su
  propia compactación, apagada para una sesión: `/token-chan nocompact`; la de
  Claude Code tiene su propio interruptor, «Idle compaction» en `/config`.
- **Un botón «⇣ Compactar»** en sus avisos de sesión pesada y de caché fría. Si
  lo pulsas mientras Claude responde, compacta en cuanto termina la respuesta.
- **Lo que guarda cada resumen.** Quien sea que compacte (tu `/compact`, Claude
  Code en su umbral o mientras no estás, incluido el resumen que escribe por
  adelantado, o ella misma), al resumen se le pide guardar tus decisiones y por
  qué, las rutas de los archivos, las tareas abiertas y el próximo paso, lo que
  pediste recordar o evitar, las cifras exactas y los comandos. Tus propias
  palabras después de `/compact` van primero.
- **Lo que ahorró compactar.** Estadísticas → «♡ Ahorro» (o `/token-chan
  saved`): los dólares y tokens que ahorró compactar antes de que se enfriara
  la caché, lo suyo (su «⇣ Compactar» incluido) y lo de Claude Code mientras
  no estabas, en la sesión, hoy, 7 y 30 días y en total; también una fila
  «Ahorro» en las estadísticas de la sesión y de los días. Una estimación a
  precios de la API (`tools/prices.json`, cotejado con la lista de precios de
  Anthropic), no una factura.
- **Un gráfico de eso.** Sobre esa tabla, un gráfico de líneas en puntos
  braille de los últimos 30 días como totales acumulados: en gris lo que
  habrías gastado sin compactar, en su color lo que sí gastaste; el hueco
  punteado entre las líneas es lo que ahorró compactar. En el teléfono se
  omite.
- **Neko mimi mode.** Después de una compactación muestra sus patitas y amasa.

## Comandos

| Comando | Qué hace |
| --- | --- |
| `/token-chan` | el siguiente consejo |
| `/token-chan stats` | las estadísticas de esta sesión |
| `/token-chan days 30` | estadísticas de los últimos días, según los registros de sesiones |
| `/token-chan saved` | lo que ahorró compactar: lo suyo y lo de Claude Code mientras no estabas |
| `/token-chan chart`, `/token-chan chart 14` | el gráfico de ahorro de 30 días o de los días indicados (de 2 a 365) |
| `/token-chan nocompact`, `/token-chan autocompact` | que ella deje o vuelva a compactar antes de que se enfríe la caché, en esta sesión |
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
se guardan en `data/` dentro de la carpeta del plugin. Sus ajustes y su ahorro
se quedan en el almacenamiento local de Claude Code.

## Pruebas

```
claude plugin test token-chan
```

- `tests/compact.test.ts` ejecuta la compactación con un reloj simulado: sin
  esperar una hora. Comprueba que ella deja la conversación a Claude Code
  donde actuará su idle compaction, que la compacta ella misma donde no
  (apagada o por debajo del umbral), que la idle compaction de Claude Code
  guarda su lista y se cuenta en «♡ Ahorro», y los precios por modelo.
- `tests/chart.test.ts` comprueba el gráfico braille y lo dibuja sobre
  «♡ Ahorro» en cada superficie.
- `tests/navigation.test.ts` comprueba los números que nunca cambian,
  «← Atrás», la línea que muestra el camino y el mapa.
- `tests/i18n.test.ts` comprueba sus cinco idiomas: inglés por defecto, el
  cambio con el comando y con el botón, cada palabra en los cinco, y que cada
  traducción cabe en los anchos de su franja; en japonés y en chino dibuja la
  franja a 80 y a 160 columnas y comprueba que nada se sale de la ventana y
  que el mapa aparece justo donde cabe.
- `tests/width.test.ts` comprueba cómo se mide el texto: un carácter japonés o
  chino ocupa dos celdas, nada se corta por la mitad, y sus iconos (× y ☼)
  ocupan una celda cada uno.
- `tests/terminal.test.ts` comprueba cómo reconoce la terminal por su
  entorno, qué dibujo elige en cada una, que tu propia elección manda y que
  `auto` se la devuelve, y que en celdas más bajas conserva sus proporciones
  y nunca se sale de la ventana.

Los tres archivos de pruebas más antiguos (compact, chart, navigation) la
ejecutan en ruso, el idioma en que se escribieron.

## Créditos

La onda de color viene de
[rainbow-spinner](https://github.com/Wizard1209/rainbow-spinner): el mismo paso
por un anillo de colores, aquí en rosa pastel y blanco.

## Licencia

MIT
