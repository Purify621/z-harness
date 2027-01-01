/** Settings “技能与 MCP” section: Skills and MCP as internal tabs.
 * Data arrives through the injected faces. */

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import { CSS } from './css.ts'
import { McpTab } from './McpTab.tsx'
import type { McpInjected } from './McpTab.tsx'
import { SkillsTab } from './SkillsTab.tsx'
import type { SkillsInjected } from './SkillsTab.tsx'
import type { Translate, CapabilitiesSectionProps } from './index.ts'

export function CapabilitiesSection(props: {
  t: Translate
  leaveGuard?: CapabilitiesSectionProps['leaveGuard']
  skills: SkillsInjected
  mcp: McpInjected
}): ReactElement {
  const { t, skills, mcp } = props
  const tabsId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])
  const rows = [
    { id: 'skills', label: t('skillsTab') },
    { id: 'mcp', label: t('mcpTab') },
  ]
  const [activeId, setActiveId] = useState('skills')
  // The skills page mounts immediately; a tab mounts only when first
  // selected, then stays mounted while hidden so drafts survive switching.
  const [visitedIds, setVisitedIds] = useState<ReadonlySet<string>>(() => new Set(['skills']))
  const [serverTarget, setServerTarget] = useState<{ name: string }>()
  const [moduleTarget, setModuleTarget] = useState<{ id: string }>()
  const openMcp = useCallback((name: string): void => {
    setServerTarget({ name })
    setActiveId('mcp')
  }, [])
  const openSkills = useCallback((id: string): void => {
    setModuleTarget({ id })
    setActiveId('skills')
  }, [])

  useEffect(() => {
    setVisitedIds((previous) => {
      if (previous.has(activeId)) return previous
      return new Set([...previous, activeId])
    })
  }, [activeId])

  return (
    <div className="dpc-shell">
      <style>{CSS}</style>

      <div className="dpc-shellTop">
        <h2 className="dpc-heading">{t('sectionNav')}</h2>
        <div className="dpc-tabs" role="tablist" aria-label={t('sectionNav')}>
          {rows.map((row, index) => {
            const selected = row.id === activeId
            return (
              <button
                key={row.id}
                ref={(element) => { tabRefs.current[index] = element }}
                id={`${tabsId}-tab-${row.id}`}
                type="button"
                role="tab"
                className="dpc-tab"
                aria-selected={selected}
                aria-controls={`${tabsId}-panel-${row.id}`}
                data-active={selected ? 'true' : undefined}
                tabIndex={selected ? 0 : -1}
                onClick={() => { setActiveId(row.id) }}
                onKeyDown={(event) => {
                  let nextIndex: number
                  switch (event.key) {
                    case 'ArrowRight': nextIndex = (index + 1) % rows.length; break
                    case 'ArrowLeft': nextIndex = (index - 1 + rows.length) % rows.length; break
                    case 'Home': nextIndex = 0; break
                    case 'End': nextIndex = rows.length - 1; break
                    default: return
                  }
                  event.preventDefault()
                  setActiveId(rows[nextIndex]?.id ?? 'skills')
                  tabRefs.current[nextIndex]?.focus()
                }}
              >
                {row.label}
              </button>
            )
          })}
        </div>
      </div>
      {rows
        .filter(row => row.id === activeId || visitedIds.has(row.id))
        .map((row) => {
          const selected = row.id === activeId
          return (
            <div
              key={row.id}
              id={`${tabsId}-panel-${row.id}`}
              className="dpc-tabPanel"
              role="tabpanel"
              aria-labelledby={`${tabsId}-tab-${row.id}`}
              hidden={!selected}
            >
              {row.id === 'skills'
                ? <SkillsTab t={t} injected={skills} active={selected} moduleTarget={moduleTarget} onOpenMcp={openMcp} />
                : <McpTab t={t} injected={mcp} serverTarget={serverTarget} onOpenSkills={openSkills} leaveGuard={props.leaveGuard} />}
            </div>
          )
        })}
    </div>
  )
}
