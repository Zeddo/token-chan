import type { ClientModule } from 'claude-code'

import { frame, type Props } from './picture'

// Token-chan in the terminal: picture.ts describes her and cuts each frame
// into cells; this draws the cells and turns the frames.

type State = { tick: number }

const FRAME_MS = 100

const Neko: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements

  try {
    if (surface.state === undefined) {
      let tick = 0

      surface.every(FRAME_MS, () => {
        // Rest while nobody looks, and when less motion was asked for.
        if (!surface.isWindowFocused || surface.isMotionReduced) {
          return
        }

        tick += 1
        surface.setState({ tick })
      })
      surface.setState({ tick: 0 })
    }

    const cells = frame(props, surface.state?.tick ?? 0)

    return (
      <Box flexDirection="column">
        {cells.map(row => (
          <Text>
            {row.map(cell =>
              cell.glyph === ' ' ? (
                ' '
              ) : (
                <Text color={cell.color} backgroundColor={cell.backgroundColor}>
                  {cell.glyph}
                </Text>
              ),
            )}
          </Text>
        ))}
      </Box>
    )
  } catch (error) {
    surface.post({ error: String(error) })

    return <Text color="#ff7fc4">(=^.^=)</Text>
  }
}

export default Neko
