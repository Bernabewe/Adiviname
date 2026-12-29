# Adivíname

Página web del juego de mesa **Adivíname** (3–6 jugadores, edad 7+), pensada para jugarse desde el celular.

## Apartados

- **Juego completo**: tablero (Inicio, 1–9, Final), peones, Pensador, tema azul (adulto) o amarillo (infantil), temporizador de 30 segundos, palabra secreta, número mágico (4–10), contador de 10 respuestas y avance automático según las reglas. Se puede jugar en un solo celular o en varios celulares conectados con un código de sala (PeerJS/WebRTC, sin servidor propio). La palabra secreta y el número mágico no se comparten con los demás celulares hasta la revelación.
- **Solo cartas**: para usar con el tablero físico. Barajar desde cero, avanzar y retroceder entre las 200 caras (400 temas), sin repetir hasta agotar el mazo.

El avance se guarda en `localStorage` del dispositivo.

## Archivos

- `index.html` — estructura
- `styles.css` — estilos (colores y nubes azules de la caja/tablero)
- `app.js` — lógica del juego y conexión entre celulares
- `cards.js` — las 200 caras mapeadas: `{azul, amarillo}`

## Publicación

Sitio estático, sin build. En Netlify: importar este repositorio, comando de build vacío y directorio de publicación raíz (`.`).
