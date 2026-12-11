/** Sidebar glyph for the embedded COS page. The sidebar owns the button and its label. */
import { IconWindowOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render the window glyph at the size the sidebar asks for.
 * The glyph is the row's direct icon child, so it shares the label's line box.
 * @param props - requested edge and selected state. The sidebar paints the selected state.
 * @returns decorative window icon.
 */
export function CosSystemIcon({ size }: PropsRuntime<'sidebar.panellist'>) {
  return <IconWindowOutlineRegular size={size} />
}
