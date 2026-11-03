# Marcación con rostro · reglas del reconocimiento

Guía para que la marcación con tablet funcione sin fallas. Si cambias algo del
reconocimiento, cámbialo aquí primero.

## Cómo funciona
1. **Registro (una vez por persona).** En Jornal → Empleados → abrir la ficha →
   **Registrar rostro**. Se toman 5 muestras: 3 de frente y 2 con la cabeza un poco
   girada (una hacia cada lado). Exige la casilla de autorización (Ley 1581 de 2012).
   Antes de guardar se revisa que ese rostro no esté ya registrado con otro nombre.
2. **Marcación en la tablet** (`marcar.html`):
   - **Mirar al frente:** 3 tomas seguidas de la misma cara, de frente y centrada.
   - **Girar la cabeza:** hacia un lado y hacia el otro (al menos 16° por lado) en
     menos de 12 segundos, sin que cambie la persona. Es la prueba de vida: una
     foto o un video en un celular no gira.
   - Se envía al servidor solo la huella numérica (no la foto) con la ubicación.
3. **Servidor** (`supabase/functions/marcar-rostro`): compara contra los rostros de
   la empresa, decide entrada o salida según la última marcación y guarda la hora,
   la ubicación, la distancia a la sede y el área del día.

## Parámetros (y por qué)
| Parámetro | Valor | Dónde | Motivo |
|---|---|---|---|
| Similitud mínima | 0,60 | servidor | Entre personas distintas se mide 0,41–0,47 |
| Margen sobre la 2.ª persona | 0,06 | servidor | Evita confundir dos personas parecidas |
| Marcación repetida | 90 s | servidor | Si alguien vuelve a pasar, no duplica |
| Tomas de frente | 3 | tablet | Tres muestras dan una comparación estable |
| Giro mínimo | 0,28 rad (~16°) | tablet | Un giro natural, no exagerado |
| Tiempo para girar | 12 s | tablet | Suficiente sin dejar la tablet bloqueada |
| Tamaño mínimo de cara | 14 % del ancho | tablet | A 40–80 cm de la tablet |
| Prueba de vida (modelos antispoof y liveness) | ≥ 0,4 | servidor | Rechaza fotos impresas y pantallas |

## Para que no falle
- **Tablet fija**, a la altura de la cara, con buena luz de frente (no una ventana detrás).
- **Chrome actualizado.** La primera vez descarga unos 10 MB de modelos; después quedan guardados.
- **Registrar en el mismo sitio** donde se va a marcar, con la misma luz.
- **Gafas oscuras, gorras o tapabocas** bajan la similitud: quitárselos al registrar y al marcar.
- **Si a alguien no lo reconoce seguido:** vuelve a registrarle el rostro (botón "Volver a registrar").
- **Si dice "Solo una persona a la vez":** había otra cara en la cámara.
- **Sede:** fíjala parado en el sitio (toca el logo de la tablet 5 veces → "Usar mi ubicación actual").
  Las marcaciones a más del radio salen marcadas como "fuera de sede".

## Datos personales
- Se guarda la huella numérica del rostro, no la foto, y solo de quien autorizó.
- "Borrar rostro" en la ficha elimina el registro de esa persona.
- La empresa debe tener la autorización firmada de cada empleado (Ley 1581 de 2012).
