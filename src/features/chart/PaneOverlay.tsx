// The focus target over the chart (TV design 6.2): the WebView never takes focus, so a transparent
// focusable sits on the pane and native owns the remote. At this stage there is one, over the whole
// host, with the screen's first focus; task 7 places one on each cell the page reports. It does not
// grow when focused (the ring stays on the pane's edge), and Select does nothing yet (task 8 enters
// the pane).
import { StyleSheet } from 'react-native'
import { Focusable } from '~/ui/tv/Focusable'

const nothing = () => {}

export function PaneOverlay({ onPress = nothing }: { onPress?: () => void }) {
  return (
    <Focusable testID="pane-overlay" preferred grow={false} onPress={onPress} style={styles.cover}>
      {null}
    </Focusable>
  )
}

const styles = StyleSheet.create({
  cover: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 0 },
})
