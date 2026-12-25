import type { ClientModule } from 'claude-code'
// The native title/button and SVG tooltip remain in the hooks overlay. This
// transparent text reserves their height with the same sizes and spacing.
type Props = {
  title: string; mark: string; age: string; columns: number
  action: string; strong: boolean; reason: string; detail: string; progress: string[]
}
type State = { hover: boolean; pressed: boolean }
const CLEAR = 'rgba(0,0,0,0)'
const CheckRow: ClientModule<Props, State> = (props, surface) => {
  const { Box, Text } = surface.elements
  if (surface.state === undefined) surface.setState({ hover: false, pressed: false })
  surface.onPointer(e => {
    const inside = surface.columns > 0 && surface.rows > 0 &&
      e.x >= Math.max(0, surface.columns - props.columns) && e.x < surface.columns &&
      e.y >= 0 && e.y < surface.rows
    let pressed = surface.state?.pressed ?? false
    if (e.type === 'down') pressed = inside && e.button === 'left'
    if (e.type === 'leave' || (e.type === 'move' && !inside)) pressed = false
    if (e.type === 'up') {
      if (pressed && inside && e.button === 'left') surface.post({ type: 'check' })
      pressed = false
    }
    surface.setState({ hover: e.type !== 'leave' && inside, pressed })
  })
  surface.onKey(e => {
    if ((e.key === 'return' || e.key === ' ') && !e.ctrl && !e.meta) surface.post({ type: 'check' })
  })
  const active = surface.state?.hover || surface.state?.pressed
  return <Box width="100%" flexDirection="row" alignItems="stretch" columnGap={2}>
    <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden" rowGap="xs">
      <Box flexDirection="row" justifyContent="space-between" columnGap={2}>
        <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden">
          <Box flexDirection="row" alignItems="flex-start" columnGap={1}>
            <Text color={CLEAR}>{props.mark}</Text>
            <Box flexGrow={1} flexShrink={1} minWidth={0} overflow="hidden"><Text color={CLEAR} wrap="truncate-end">{props.title}</Text></Box>
          </Box>
        </Box>
        <Box flexShrink={0}><Text color={CLEAR} size="footnote" tabular>{props.age}</Text></Box>
      </Box>
      <Box flexDirection="column">
        {props.action ? <Box flexDirection="column" rowGap="xs">
          <Text color={CLEAR} wrap="wrap" bold={props.strong}>{props.action}</Text>
          {props.reason && <Text color={CLEAR} size="footnote" wrap="wrap">{props.reason}</Text>}
        </Box> : props.detail ? <Text color={CLEAR} size="footnote" wrap="wrap">{props.detail}</Text> : null}
        {props.progress.map((line, i) => <Box key={`progress:${i}`}><Text color={CLEAR} size="footnote">{line}</Text></Box>)}
      </Box>
    </Box>
    <Box width={props.columns} flexShrink={0} flexDirection="column" alignItems="center" justifyContent="center"
      borderStyle="round" borderColor={CLEAR}
      backgroundColor={surface.state?.pressed ? 'rgba(34,197,94,0.28)' : active ? 'rgba(34,197,94,0.16)' : CLEAR}>
      <Text color={active ? 'success' : 'subtle'}>☐</Text>
    </Box>
  </Box>
}
export default CheckRow
