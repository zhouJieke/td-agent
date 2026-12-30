import { PLUGIN_ID } from '../../shared/constants'
import { UNGROUPED_ROW_KEY } from '../constants'
import { cssr } from '../utils/cssr'

const { c } = cssr

const surface = '[data-slot="sidebar"] > div:has(> [class$="_logoRow"])'
const wide = '[data-slot="sidebar"] > div:has([data-sidebar-scrollport])'
const navigation = '[data-sidebar-scrollport] > nav[aria-label]'
const panel = 'button[aria-describedby]:has([data-slot="sidebar.panellist"])'
const create = '[data-slot="sidebar.session.action"] button[class$="_newSession"]'
const workspace = '[data-sidebar-list-area] [data-row-key^="workspace:"][role="treeitem"]'
const session = '[data-sidebar-list-area] [data-row-key^="session:"][role="treeitem"]'

const ungrouped = `[data-row-key="${UNGROUPED_ROW_KEY}"]`
const arrow = 'M6 9l6 6 6-6'

function icon(path: string, size: number, stroke = 1.7) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}" fill="${stroke ? 'none' : 'black'}" fill-rule="evenodd" stroke="black" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"/></svg>`
  return {
    flex: 'none',
    width: `${size}px`,
    height: `${size}px`,
    backgroundColor: 'currentColor',
    mask: `url("data:image/svg+xml,${encodeURIComponent(svg)}") center / contain no-repeat`,
  }
}

function glyph(selector: string, path: string, size: number, stroke?: number) {
  return c(selector, icon(path, size, stroke), [c('> *', { display: 'none' })])
}

export default c([
  c(surface, {
    '--dsh-sidebar-accent': '#10233f',
    '--dsh-sidebar-muted': '#626973',
    '--dsh-sidebar-text': '#242932',
    '--dsh-sidebar-secondary': '#717680',
    '--dsh-sidebar-line': '#dfe2e6',
    '--dsh-sidebar-active': 'linear-gradient(105deg, #fff, #eff4fd)',
    '--dsh-sidebar-selected': '#fff',
    '--dsh-sidebar-segment': '#e6e9ed',
    '--dsh-sidebar-depth': '0 1px 2px #17263d0a, 0 3px 8px -4px #17263d1f, inset 0 0 0 1px #192c450a',
    '--dsw-alias-label-tertiary': 'var(--dsh-sidebar-muted)',
    'background': [
      'radial-gradient(ellipse 130px 85px at 67% calc(100% - 75px), #d8def996, transparent)',
      'linear-gradient(to top, #edf1f6, #e0eaf8e6 64px, transparent 78px)',
      'radial-gradient(ellipse 90% 129px at 85% calc(100% - 104px), #aed6fb, transparent)',
      'radial-gradient(ellipse 175% 204px at 16% calc(100% - 70px), #d8eafd, transparent)',
      'radial-gradient(circle 238px at 94% 119px, #aac8f83d, transparent)',
      'radial-gradient(ellipse 360px 305px at -15% 0, #fdfcfa, transparent 73%)',
      'linear-gradient(164deg, #f1f3f5, #f6f7f8 42%, #f4f5f6 74%, #eff1f4)',
    ].join(', '),
  }, [
    c('nav > [class*="_panelEntry"]:has([data-dsh-hidden-panel])', { display: 'none' }),
    c(':is(button, [role="treeitem"]):focus-visible', { outline: '2px solid var(--dsh-sidebar-accent)', outlineOffset: '-2px' }),
    c('[data-dsh-sidebar-account], [data-dsh-sidebar-identity], [data-dsh-sidebar-account-actions]', { display: 'flex', alignItems: 'center' }),
    c('[data-dsh-sidebar-account]', { boxSizing: 'border-box', gap: '6px', fontSize: '14px', fontWeight: 550 }),
    c('[data-dsh-sidebar-identity]', { flex: '1', minWidth: '0', gap: '10px' }, [
      c('[data-dsh-sidebar-avatar] + span', { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }),
    ]),
    c('[data-dsh-sidebar-account-actions]', { flex: 'none', gap: '4px' }),
    c('[data-dsh-sidebar-avatar]', {
      display: 'grid',
      flex: 'none',
      placeItems: 'center',
      width: '32px',
      height: '32px',
      borderRadius: '50%',
      cornerShape: 'round',
      color: '#fff',
      background: 'linear-gradient(166deg, #687c9a, #2f415f)',
      fontSize: '13px',
      fontWeight: 500,
    }, [c('&[data-initial]::before', { content: 'attr(data-initial)' })]),
    c('[data-dsh-sidebar-account-actions] button', { minWidth: '0', width: '36px', padding: '0', color: 'var(--dsh-sidebar-muted)' }, [
      c('svg', { flex: 'none' }),
      glyph('&[data-settings-trigger] > svg', 'M10 2h4l.7 2.5 2.4 1.4 2.6-.6 2 3.4-1.9 2V13l1.9 2.2-2 3.5-2.6-.6-2.4 1.4L14 22h-4l-.7-2.5-2.4-1.4-2.6.6-2-3.5L4.2 13v-2.4L2.3 8.7l2-3.4 2.6.6 2.4-1.4zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0', 17),
      glyph('&[aria-busy] > svg', 'M11 3H5Q3 3 3 5v14q0 2 2 2h6M10 12h12m-5-5 5 5-5 5', 17),
    ]),
  ]),
  c(`${surface}:not(:has([data-sidebar-scrollport]))`, [
    c('[data-dsh-sidebar-account], [data-dsh-sidebar-account-actions]', { flexDirection: 'column', marginInline: '0' }),
    c('[data-dsh-sidebar-account]', { marginBlock: '8px 10px', width: '36px' }),
  ]),
  c(`body[data-ds-dark-theme] ${surface}`, {
    '--dsh-sidebar-accent': '#c7dcff',
    '--dsh-sidebar-muted': '#b6c1d2',
    '--dsh-sidebar-text': '#e3eaf5',
    '--dsh-sidebar-secondary': '#a7b4c7',
    '--dsh-sidebar-line': '#536177',
    '--dsh-sidebar-active': 'linear-gradient(105deg, #394c67, #2c3b51)',
    '--dsh-sidebar-selected': '#334154',
    '--dsh-sidebar-segment': '#111b29',
    '--dsh-sidebar-depth': '0 2px 8px #0003, inset 0 0 0 1px #ffffff0f',
    'background': 'radial-gradient(ellipse 110% 230px at 72% 100%, #304969, transparent), radial-gradient(circle 270px at 100% 12%, #23334b, transparent), #171e28',
  }, [
    c('[data-sidebar-scrollport]::after', { filter: 'invert(1) hue-rotate(180deg) brightness(1.2)', maskImage: 'linear-gradient(transparent, black 22%, black 75%, transparent)' }),
    c(create, { background: '#23436b' }),
  ]),
  c(wide, {
    '--dsh-sidebar-inline-padding': '16px',
    '--dsh-sidebar-label-gap': '9px',
    '--dsh-sidebar-paint-inset': '0px',
    'padding-bottom': '0',
  }, [
    c('[class$="_logoRow"]:has([data-dsh-brand-lockup])', { paddingInline: '5px 0' }, [
      c('[class*="_brand"]:has(> [class$="_brandIdentity"])', { justifyContent: 'flex-start !important' }),
      c('[data-dsh-brand-lockup]', { width: '115px' }),
    ]),
    c('[class$="_topStrip"] + [class$="_logoRow"]', { height: '48px', padding: '0 36px 7px 5px' }),
    c('[class$="_topStrip"]', { justifyContent: 'flex-end', paddingRight: '17px' }, [
      c('[data-sidebar-toggle]', { transform: 'translateY(36px) !important', zIndex: 1, color: 'var(--dsh-sidebar-muted)' }),
    ]),
    glyph('[data-sidebar-toggle] > svg', 'M5.5 4h13A2.5 2.5 0 0 1 21 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11A2.5 2.5 0 0 1 5.5 4ZM9 4v16', 18),
    c('[class$="_newSessionRow"]', { margin: '6px 0' }),
    c(create, {
      height: '42px',
      paddingInline: '14px',
      border: '0',
      borderRadius: '10px',
      color: '#fff',
      background: '#162945',
      boxShadow: '0 3px 7px -3px #10233f42, inset 0 0 0 1px #ffffff0a',
      fontWeight: 600,
    }, [
      c('&:hover', { filter: 'brightness(1.1)' }),
      c('&:active', { filter: 'brightness(.94)' }),
      c('&:focus-visible', { outlineColor: '#fff', outlineOffset: '-4px' }),
      c('[class$="_newSessionContent"]', { width: 'auto', justifyContent: 'flex-start', gap: '11px', marginLeft: '1px' }),
      glyph('[class$="_newSessionContent"] > svg', 'M12 4H7a4 4 0 0 0-4 4v12l4-2h9a4 4 0 0 0 4-4v-2M18 2v7m-3.5-3.5h7', 20, 1.8),
      c('[class$="_newSessionShortcut"]', { marginRight: '5px', opacity: 0.86 }, [c('span, kbd', { color: 'inherit' })]),
    ]),
    c('[data-sidebar-scrollport]', {
      marginInline: '-16px',
      gridTemplateColumns: '16px minmax(0, 1fr) 16px',
      gridTemplateRows: '8px max-content 20px max-content minmax(0, 1fr)',
    }, [
      c('&::after', {
        content: '""',
        gridColumn: '1 / -1',
        gridRow: '5',
        alignSelf: 'end',
        justifySelf: 'center',
        height: 'clamp(0px, (100% - 70px) * 4, min(100%, 212px))',
        aspectRatio: '1.7',
        maxWidth: '280px',
        pointerEvents: 'none',
        background: `url("plugins/${PLUGIN_ID}/assets/sidebar-reassembly-7965f2584cbd.webp") center / cover no-repeat`,
        maskImage: 'linear-gradient(transparent, black 10%, black 97%, transparent), linear-gradient(90deg, transparent, black 10%, black 90%, transparent)',
        maskComposite: 'intersect',
      }),
    ]),
    c('[class$="_scrollFade"]', { background: 'linear-gradient(transparent, color-mix(in srgb, var(--dsh-sidebar-segment) 65%, transparent))', height: '8px' }),
    c(navigation, { gap: '3px', marginBottom: '0' }, [
      c('> [class*="_panelEntry"]', { minWidth: '0', background: 'transparent' }),
      c(panel, {
        minHeight: '40px',
        gap: '12px',
        padding: '6px 14px',
        borderRadius: '10px',
        color: 'var(--dsh-sidebar-text) !important',
        fontWeight: 400,
      }, [
        c('&:hover', { background: 'var(--dsw-alias-interactive-bg-hover)' }),
        c('&[aria-current="page"]', {
          color: 'var(--dsh-sidebar-accent) !important',
          fontWeight: 600,
          background: 'var(--dsh-sidebar-active)',
          boxShadow: 'var(--dsh-sidebar-depth)',
        }),
        c('[class$="_panelGlyph"]', { width: '19px', color: 'inherit' }),
        c('[class$="_panelGlyph"]:has([data-plugin="dsh-tauri-scheduler"])', { position: 'relative' }, [
          glyph('svg', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0', 19, 1.8),
          c('&::after', { content: '""', position: 'absolute', color: '#df4836', ...icon('M12 6.5v5.6l3.7 2.2', 19, 2) }),
        ]),
        glyph('[data-plugin="dsh-tauri-skill-hub"] > svg', 'M1.7 9.4 12 4.3l10.3 5.1L12 14.5 1.7 9.4ZM5 11.4v5.3q7 5.7 14 0v-5.3M22.3 10v5.2', 19),
        glyph('[data-plugin="dsh-tauri-extension"] > svg', 'M7 3v5m10-5v5M4 8h16v2a8 8 0 0 1-16 0ZM12 18v3M9 12h6', 19),
        c('[class$="_panelTrailing"]:has([data-slot="sidebar.panellist.trailing"]:empty)', { display: 'none' }),
      ]),
    ]),
    c('.dim-regionSwitch[role="tablist"]', {
      marginBlock: '0 18px',
      gap: '0',
      padding: '3px',
      border: '0',
      borderRadius: '10px',
      background: 'var(--dsh-sidebar-segment)',
      boxShadow: 'inset 0 1px 2px #1d2d450c',
    }, [
      c('[role="tab"]', { gap: '7px', minHeight: '30px', border: '0', borderRadius: '8px', fontSize: '13px', color: 'var(--dsh-sidebar-muted)' }),
      glyph('[role="tab"]:first-child > svg', 'M10 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 11l4 4L22 4', 16, 1.9),
      glyph('[role="tab"]:last-child > svg', 'M9 3 6 21M18 3l-3 18M3 9h19M2 15h19', 16, 1.9),
      c('[role="tab"]:hover', { color: 'var(--dsw-alias-label-primary)' }),
      c('[role="tab"][aria-selected="true"]', {
        color: 'var(--dsw-alias-label-primary)',
        background: 'var(--dsh-sidebar-selected)',
        boxShadow: '0 1px 3px #17263d16, 0 1px 1px #17263d08',
        fontWeight: 550,
      }),
    ]),
    c('[data-sidebar-workspace-header]', { height: '29px', marginBottom: '7px', paddingLeft: '10px' }, [
      c('[class*="_sectionLabel"]', { color: 'var(--dsh-sidebar-secondary)', fontSize: '12px', fontWeight: 500 }),
      glyph('svg[data-icon="dsw-icon-search-outline-regular"]', 'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0ZM15 15l6 6', 16, 1.9),
      glyph('svg[data-icon="dsw-icon-sliders-two-outline-regular"]', 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', 16),
      glyph('svg[data-icon="dsw-icon-project-add-outline-regular"]', 'M12 4v16M4 12h16', 17, 2),
    ]),
    c('[data-sidebar-list-area]', {
      marginInline: '0',
      padding: '0 max(0px, 8px - var(--dsh-scrollbar-width)) 0 8px',
      borderRadius: '12px',
      background: 'linear-gradient(120deg, color-mix(in srgb, var(--dsh-sidebar-selected) 98%, transparent), color-mix(in srgb, var(--dsh-sidebar-selected) 79%, transparent))',
      boxShadow: '0 1px 2px #16263d06, 0 5px 15px -9px #16263d1f, 0 0 0 .5px #1828390b',
    }),
    c('[data-sidebar-list-area] [class$="_list"]', { paddingBottom: '8px' }),
    c('[class$="_groupSection"] > * + *', { marginTop: '0' }),
    c('[class$="_groupSection"] + [class$="_groupSection"]', { marginTop: '3px' }),
    c(workspace, { borderRadius: '8px', gap: '9px', paddingInline: 'calc(3px + var(--dsh-workspace-indent, 0px)) 3px', height: '43px', fontWeight: 550, fontSize: '13.5px' }, [
      c('[class$="_title"]', { fontSize: 'inherit' }),
      c('[class$="_chevron"]', { display: 'inline-flex', width: '13px', color: 'var(--dsh-sidebar-secondary)' }),
      glyph('[class$="_chevron"] svg', arrow, 13, 2),
      c('&[aria-expanded="true"] [class$="_chevron"] svg', { transform: 'none' }),
      c('&[aria-expanded="false"] [class$="_chevron"] svg', { transform: 'rotate(-90deg)' }),
      c(`&:not(${ungrouped})`, { borderBottom: '1px solid color-mix(in srgb, var(--dsh-sidebar-line) 50%, transparent)', borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }, [
        c('[class*="_folder"]', { display: 'inline-flex', width: '18px', color: 'var(--dsh-sidebar-accent)' }),
        glyph('[class*="_folder"] > svg', 'M2 8V6q0-2 2-2h5l3 3h8q2 0 2 2v9q0 2-2 2H4q-2 0-2-2ZM4.8 9.65h14.4v1.3H4.8Z', 18, 0),
        c('[class$="_chevron"]', { order: 1 }),
        c('&:hover [class$="_chevron"], &[class*="_menuOpen"] [class$="_chevron"]', { display: 'none' }),
      ]),
      c(`&${ungrouped}`, { paddingLeft: '5px', gap: '6px', height: '34px', fontSize: '12px', fontWeight: 400, color: 'var(--dsh-sidebar-secondary)' }, [
        c('[class*="_folder"]', { display: 'none' }),
      ]),
    ]),
    c(session, { height: '35px', borderRadius: '8px', paddingRight: '6px', color: 'var(--dsh-sidebar-text)' }, [
      c('> [class$="_title"]', { fontSize: '13px' }),
      c('[class*="_timestamp"]', { fontSize: '11px', color: 'var(--dsh-sidebar-secondary)', fontVariantNumeric: 'tabular-nums' }),
      c('> [class$="_slot"]', { width: '15px', color: 'var(--dsh-sidebar-secondary)' }),
      c('> [class$="_slot"]:empty::after, [data-slot="sidebar.session.row.leading"]:not(:has(> :not(:empty)))::before', {
        content: '""',
        ...icon('M8 19l-5 2V8a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v7a4 4 0 0 1-4 4H8Z', 15),
      }),
    ]),
    c('[class$="_groupSection"] [data-row-key^="session:"]', { paddingLeft: 'calc(31px + var(--dsh-workspace-indent, 0px))' }, [
      c('> [class$="_slot"]', { position: 'relative' }, [
        c('&::before', { content: '""', position: 'absolute', left: '-20px', bottom: '50%', width: '11px', height: '35px', border: 'solid var(--dsh-sidebar-line)', borderWidth: '0 0 1px 1px', borderBottomLeftRadius: '6px', pointerEvents: 'none' }),
      ]),
    ]),
    c(`${session}[aria-selected="true"]`, {
      color: 'var(--dsh-sidebar-accent)',
      fontWeight: 600,
      backgroundColor: 'color-mix(in srgb, var(--dsh-sidebar-accent) 10%, var(--dsh-sidebar-selected))',
    }),
    c('[data-dsh-sidebar-account]', {
      height: '72px',
      margin: '0',
      padding: '0 0 1px 5px',
      borderTop: '1px solid var(--dsw-alias-border-l2)',
      boxShadow: 'inset 0 1px color-mix(in srgb, var(--dsh-sidebar-selected) 80%, transparent)',
    }, [
      c('[data-dsh-sidebar-account-actions]', { gap: '0', marginRight: '-2px' }),
      c('[data-dsh-sidebar-avatar]', { boxShadow: 'inset 0 1px 2px #ffffff35, 0 1px 3px #12244220' }),
    ]),
  ]),
  c('@media (prefers-reduced-motion: reduce)', [
    c(`${wide} [data-sidebar-scrollport]::after`, { backgroundImage: `url("plugins/${PLUGIN_ID}/assets/sidebar-still-86e4e51c782b.webp")` }),
  ]),
])
