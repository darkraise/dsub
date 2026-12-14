import { Tabs, TabsContent, TabsList, TabsTrigger } from 'darkraise-ui'
import { useState } from 'react'
import { useApp } from '../app'
import { Currency } from './Currency'
import { Sharing } from '../Sharing'
import { Connections } from './Connections'
import { Delivery } from './Delivery'
import { History } from './History'
import { Library } from './Library'
import { Data, General, Security } from './Preferences'
import './settings.css'

function PrefTabs({
  sections,
  active,
  change,
}: {
  sections: [string, string, React.ReactNode][]
  active?: string
  change?: (value: string) => void
}) {
  return (
    <Tabs
      defaultValue={sections[0][0]}
      value={active}
      onValueChange={change}
      variant="underline"
      color="accent"
    >
      <div className="pref-tabs">
        <TabsList>
          {sections.map(([key, label]) => (
            <TabsTrigger key={key} value={key}>
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {sections.map(([key, , content]) => (
        <TabsContent key={key} value={key}>
          {content}
        </TabsContent>
      ))}
    </Tabs>
  )
}

export function SettingsPage() {
  const { t, member } = useApp()
  return (
    <div className="preferences">
      <div className="page-head">
        <h1>{t('Settings', '设置')}</h1>
      </div>
      <PrefTabs
        sections={[
          ['general', t('General', '常规'), <General />],
          ['currency', t('Currency', '货币'), <Currency />],
          ['library', t('Options', '选项'), <Library />],
          ['security', t('Security', '安全'), <Security />],
          ['data', t('Data', '数据'), <Data />],
          ...(!member
            ? [['sharing', t('Sharing', '共享'), <Sharing />] as [string, string, React.ReactNode]]
            : []),
        ]}
      />
    </div>
  )
}

export function Notifications() {
  const { t, demo } = useApp()
  const [active, setActive] = useState('reminders')
  const [ids, setIds] = useState<number[] | null>(null)
  function show(tab: string) {
    setActive(tab)
    window.scrollTo(0, 0)
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>('.pref-tabs [aria-selected="true"]')?.focus(),
    )
  }
  function showHistory(selected: number[]) {
    setIds(selected)
    show('history')
  }
  return (
    <div className="preferences">
      <div className="page-head">
        <h1>{t('Notifications', '通知')}</h1>
      </div>
      <PrefTabs
        active={active}
        change={(value) => {
          setActive(value)
          setIds(null)
        }}
        sections={[
          [
            'reminders',
            t('Reminders', '提醒'),
            <Delivery
              showHistory={showHistory}
              openConnections={demo ? undefined : () => show('connections')}
            />,
          ],
          ...(!demo
            ? [
                ['connections', t('Connections', '连接'), <Connections />] as [
                  string,
                  string,
                  React.ReactNode,
                ],
              ]
            : []),
          ['history', t('History', '历史记录'), <History ids={ids} showAll={() => setIds(null)} />],
        ]}
      />
    </div>
  )
}
