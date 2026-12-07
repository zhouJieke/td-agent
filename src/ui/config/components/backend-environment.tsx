import { Button, ListBox, Select } from '@heroui/react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { If } from 'react-if-lite'
import { queryKeys } from '@/config/query-keys'
import { toast } from '@/utils/toast'

interface BackendEnvironment {
  environment: 'production' | 'test' | null
  url: string
}

export function BackendEnvironmentSwitch({ login = false }: { login?: boolean }) {
  const { t } = useTranslation()
  const development = useQuery({
    queryKey: queryKeys.devBuild,
    queryFn: () => invoke<boolean>('is_dev_build'),
    enabled: isTauri(),
    retry: false,
    staleTime: Infinity,
  })
  const [open, setOpen] = useState(false)

  return (
    <If cond={development.data === true}>
      <If cond={login} else={<BackendEnvironmentEditor />}>
        <details className="login-help" onToggle={event => setOpen(event.currentTarget.open)}>
          <summary>{t('network.environment')}</summary>
          <div className="login-help-content w-[min(360px,80vw)]!">
            <If cond={open}><BackendEnvironmentEditor /></If>
          </div>
        </details>
      </If>
    </If>
  )
}

function BackendEnvironmentEditor() {
  const { t } = useTranslation()
  const native = isTauri()
  const current = useQuery({
    queryKey: queryKeys.backendEnvironment,
    queryFn: () => invoke<BackendEnvironment>('desktop_backend_environment'),
    enabled: native,
    retry: false,
  })
  const [selection, setSelection] = useState<string>()
  const selected = selection ?? current.data?.environment ?? 'custom'
  const environments = ['production', 'test']
  if (!current.data?.environment)
    environments.push('custom')
  const canSwitch = native && current.isSuccess && selected !== 'custom' && selected !== current.data?.environment
  const { mutate: switchEnvironment, isPending } = useMutation({
    mutationFn: () => invoke('desktop_switch_backend_environment', { environment: selected }),
    onError: () => toast(t('network.environment_switch_failed'), { variant: 'danger' }),
  })

  return (
    <div className="space-y-2" data-testid="dsh-backend-environment">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink">{t('network.environment')}</span>
        <div className="flex items-center gap-2">
          <Select
            aria-label={t('network.environment')}
            selectedKey={selected}
            onSelectionChange={key => setSelection(String(key))}
            isDisabled={!current.isSuccess || isPending}
            variant="secondary"
            className="w-32"
          >
            <Select.Trigger className="min-h-8! h-8 items-center py-0">
              <Select.Value />
              <Select.Indicator />
            </Select.Trigger>
            <Select.Popover>
              <ListBox>
                {environments.map(environment => (
                  <ListBox.Item key={environment} id={environment} isDisabled={environment === 'custom'} textValue={t(`network.environment_${environment}`)}>
                    {t(`network.environment_${environment}`)}
                  </ListBox.Item>
                ))}
              </ListBox>
            </Select.Popover>
          </Select>
          <Button size="sm" variant="secondary" isDisabled={!canSwitch || isPending} isPending={isPending} onPress={() => switchEnvironment()}>
            {t('network.environment_switch')}
          </Button>
        </div>
      </div>
      <If cond={Boolean(current.data?.url)}>
        <p className="break-all text-xs text-muted">{t('network.environment_current', { url: current.data?.url })}</p>
      </If>
      <p className="text-xs text-muted">{t('network.environment_hint')}</p>
      <If cond={current.isError}>
        <Button size="sm" variant="ghost" onPress={() => void current.refetch()}>{t('network.environment_retry')}</Button>
      </If>
    </div>
  )
}
