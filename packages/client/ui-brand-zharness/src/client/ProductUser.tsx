/** Sidebar row for the signed-in product user. Choosing it opens Settings and Sign out. */
import { useCallback, useState, type ReactNode, type SyntheticEvent } from 'react'
import { ICON_REGULAR_STROKE, IconSettingsOutlineRegular, Menu } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ProductUserView } from './product-user.ts'
import { NS } from './Brand.tsx'
import css from './product-user.module.css'

/** Launcher props: sidebar geometry, settings navigation, sign-out, and the product-user snapshot. */
export type ProductUserLauncherProps =
  & PropsRuntime<'settings.launcher'>
  & PropsLocale<typeof NS>
  & InjectFace<{
    hooks: { productUser: HostObservable<ProductUserView | null> }
    /** Clear the stored session and return to the login window. */
    signOut: () => Promise<void>
  }>

/** @returns the same logout glyph the account menu used, at the menu row size. */
function SignOutIcon(): ReactNode {
  return <svg width="14" height="14" viewBox="-.5 -.5 17 17" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" strokeWidth={ICON_REGULAR_STROKE}>
    <path vectorEffect="non-scaling-stroke" d="M5.5 1.5H3C2.17 1.5 1.5 2.17 1.5 3V13C1.5 13.83 2.17 14.5 3 14.5H5.5M5 8H14.5M10.5 4L14.5 8L10.5 12" stroke="currentColor" strokeLinejoin="round" />
  </svg>
}

/**
 * Show the current user. The row opens a menu with Settings and Sign out.
 * @param props - sidebar width, settings action, sign-out, copy, and the desktop user snapshot.
 * @returns the sidebar launcher.
 */
export function ProductUserLauncher({
  wide, openSettings, settingsShortcut, signOut, t, useProductUser,
}: ProductUserLauncherProps): ReactNode {
  const user = useProductUser(value => value)
  const [open, setOpen] = useState(false)
  const [avatarFailed, setAvatarFailed] = useState(false)
  const name = user?.userName ?? t('signedIn')
  const initial = name.slice(0, 1)
  const showAvatar = user !== null && user.avatarUrl !== '' && !avatarFailed
  const avatarFailedToLoad = useCallback((_event: SyntheticEvent<HTMLImageElement>): void => { setAvatarFailed(true) }, [])
  const closeMenu = useCallback((): void => { setOpen(false) }, [])
  const selectMenu = useCallback((id: string): void => {
    setOpen(false)
    if (id === 'settings') openSettings()
    else void signOut().catch((_error: unknown) => {
      // The shell owns relaunch. A rejected handoff leaves the current window in place.
    })
  }, [openSettings, signOut])
  const toggleMenu = useCallback((): void => { setOpen(value => !value) }, [])
  return <div className={css.root} data-collapsed={!wide}>
    <Menu open={open} side="top" className={css.anchor} onClose={closeMenu}
      onSelect={selectMenu}
      items={[
        { id: 'settings', label: t('settings'), icon: <IconSettingsOutlineRegular size={14} />,
          ...(settingsShortcut === undefined ? {} : { shortcut: settingsShortcut }) },
        { id: 'signOut', label: t('signOut'), icon: <SignOutIcon /> },
      ]}
      anchor={<button type="button" className={css.user} data-collapsed={!wide} aria-label={name}
        aria-haspopup="menu" aria-expanded={open} onClick={toggleMenu}>
        <span className={css.avatar}>
          {showAvatar ? <img src={user.avatarUrl} alt="" onError={avatarFailedToLoad} /> : initial}
        </span>
        {wide && <span className={css.text}>
          <span className={css.name}>{name}</span>
          {user !== null && <span className={css.account}>{user.userAccount}</span>}
        </span>}
      </button>} />
  </div>
}
