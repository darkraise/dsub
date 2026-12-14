import { useState } from 'react'
import {
  Button,
  NumberInput,
  NumberInputControl,
  NumberInputDecrementTrigger,
  NumberInputField,
  NumberInputIncrementTrigger,
  NumberInputLabel,
  NumberInputTriggerGroup,
} from 'darkraise-ui'
import { CloudUpload } from 'lucide-react'
import { useApp } from '../app'
import { Form } from '../ui'
import { Fault, Section } from './ui'
import { useTask } from './useTask'

export function Uploads() {
  const { settings, t } = useApp()
  const { busy, error, run } = useTask()
  const [size, setSize] = useState(settings.uploadChunkMiB)
  const valid = Number.isInteger(size) && size >= 1 && size <= 95
  return (
    <Section
      icon={CloudUpload}
      title={t('Uploads', '上传')}
      description={t(
        'Backups and imports are sent in chunks of this size. Keep it below the request body limit of your reverse proxy.',
        '备份和导入会按此大小分块发送。请保持小于反向代理的请求体大小限制。',
      )}
    >
      <Form
        className="pref-form"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid)
            void run(
              '/settings',
              'PUT',
              { uploadChunkMiB: size },
              t('Upload settings saved', '上传设置已保存'),
            )
        }}
      >
        <NumberInput
          className="pref-field"
          min={1}
          max={95}
          step={1}
          precision={0}
          disabled={busy}
          value={size}
          onValueChange={({ valueAsNumber }) => setSize(valueAsNumber)}
        >
          <NumberInputLabel>{t('Chunk size (MiB)', '分块大小 (MiB)')}</NumberInputLabel>
          <NumberInputControl>
            <NumberInputField required aria-describedby="chunk-description" />
            <NumberInputTriggerGroup>
              <NumberInputIncrementTrigger aria-label={t('Increase chunk size', '增大分块')} />
              <NumberInputDecrementTrigger aria-label={t('Decrease chunk size', '减小分块')} />
            </NumberInputTriggerGroup>
          </NumberInputControl>
        </NumberInput>
        <p id="chunk-description" className="muted">
          {t('Between 1 and 95 MiB. The default is 8 MiB.', '范围 1 到 95 MiB，默认 8 MiB。')}
        </p>
        <Fault error={error} />
        <div className="pref-actions">
          <Button type="submit" loading={busy} disabled={busy || !valid || size === settings.uploadChunkMiB}>
            {t('Save', '保存')}
          </Button>
        </div>
      </Form>
    </Section>
  )
}
