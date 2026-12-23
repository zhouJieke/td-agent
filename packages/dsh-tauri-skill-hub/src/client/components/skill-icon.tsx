import type { ReactElement } from 'react'
import { Card, GraduationCap, Icon } from 'dsh-tauri-ui/client'
import { useState } from 'react'

const ICON_COLORS = ['#537da8', '#ad764c', '#7462c4', '#43867f', '#b76686', '#63854d'] as const

export function SkillIcon({ name, logoUrl }: { name: string, logoUrl?: string | null }): ReactElement {
  const [failed, setFailed] = useState(false)
  const url = typeof logoUrl === 'string' ? logoUrl.trim() : ''
  if (!failed && /^https?:\/\/\S+$/i.test(url)) {
    return (
      <img
        src={url}
        alt=""
        referrerPolicy="no-referrer"
        className="h-[48px] w-[48px] shrink-0 rounded-[14px] object-contain"
        onError={() => setFailed(true)}
      />
    )
  }

  const color = ICON_COLORS[Array.from(name).reduce((sum, character) => sum + character.codePointAt(0)!, 0) % ICON_COLORS.length]

  return (
    <Card.Icon
      className="h-[48px] w-[48px] shrink-0 rounded-[14px] border-none text-white"
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      <Icon as={GraduationCap} size={26} />
    </Card.Icon>
  )
}
