import type { ClientModule } from 'claude-code'

// A red exclamation mark that blinks beside a figure worth a look. With less
// motion asked for it stands still.

type Props = { color?: string }
type State = { isLit: boolean }

const BLINK_MS = 450

const Alert: ClientModule<Props, State> = (props, surface) => {
  const { Text } = surface.elements

  if (surface.state === undefined) {
    let isLit = true

    surface.every(BLINK_MS, () => {
      if (surface.isMotionReduced) {
        return
      }

      isLit = !isLit
      surface.setState({ isLit })
    })
    surface.setState({ isLit })
  }

  return (
    <Text bold color={props.color ?? '#ff4d4d'}>
      {(surface.state?.isLit ?? true) ? '!' : ' '}
    </Text>
  )
}

export default Alert
