import { useInvoke } from 'dsh-tauri/client'
import { locale } from '../locales'

export function ApplicationVersion() {
  locale.useLocale()
  const { data } = useInvoke<{ app_version: string }>('get_runtime_info')

  return (
    <div className="py-[16px] text-[14px] leading-[22px] text-primary">
      {locale.text('applicationVersion', { version: data?.app_version ?? '—' })}
    </div>
  )
}
