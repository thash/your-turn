import type { ClientModule } from 'claude-code'

/** One hit region for the chevron, label, badge and their spacing. */
type Props = { label: string; count: number; open: boolean }
type State = { hover: boolean; pressed: boolean }

const GroupToggle: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  if (surface.state === undefined) {
    const local: State = { hover: false, pressed: false }
    surface.setState({ ...local })
    surface.onPointer(event => {
      // A delivered pointer event can precede cell measurements. Enforce each
      // upper bound only when known; leave still cancels a captured press.
      const inside = event.x >= 0 && event.y >= 0 &&
        (surface.columns <= 0 || event.x < surface.columns) &&
        (surface.rows <= 0 || event.y < surface.rows)
      switch (event.type) {
        case 'enter':
          local.hover = true
          break
        case 'move':
          local.hover = inside
          break
        case 'leave':
          local.hover = false
          local.pressed = false
          break
        case 'down':
          local.pressed = event.button === 'left' && inside
          local.hover = inside
          break
        case 'up':
          if (event.button === 'left' && local.pressed && inside) surface.post({ type: 'toggle' })
          local.pressed = false
          local.hover = inside
          break
      }
      surface.setState({ ...local })
    })
    surface.onKey(event => {
      if ((event.key === 'return' || event.key === ' ') && !event.ctrl && !event.meta) {
        surface.post({ type: 'toggle' })
      }
    })
  }
  const hover = surface.state?.hover ?? false
  const pressed = surface.state?.pressed ?? false
  return (
    <Box
      flexDirection="row"
      alignItems="center"
      columnGap={1}
      paddingX={1}
      width="100%"
      height="100%"
      {...(hover || pressed ? { backgroundColor: pressed ? 'rgba(128,128,128,0.22)' : 'rgba(128,128,128,0.10)' } : {})}
    >
      <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
        <Text color={hover ? 'text' : 'subtle'} wrap="truncate-end">
          {props.open ? '⌄' : '›'} {props.label}
        </Text>
      </Box>
      <Box key="count" flexShrink={0} paddingX={1} backgroundColor={hover ? 'rgba(128,128,128,0.24)' : 'rgba(128,128,128,0.16)'}>
        <Text color="text" size="footnote" tabular>{props.count}</Text>
      </Box>
    </Box>
  )
}

export default GroupToggle
