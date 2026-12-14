import { Hint } from './ui'
import { useId, useState } from 'react'
import { Area, Bar, ComposedChart, CartesianGrid, XAxis, YAxis } from 'recharts'
import { EmptyState } from 'darkraise-ui'
import { ChartContainer, ChartTooltip } from 'darkraise-ui/components/chart'
import { ChartPie } from 'lucide-react'
import { useApp } from './app'
import { sum } from './analysis'

const colors = ['#7160ef', '#27bba8', '#ffac50', '#578ffa', '#ec78ae', '#8ba2b8']
export function EmptyChart() {
  const { t } = useApp()
  return (
    <EmptyState
      className="empty-chart"
      icon={<ChartPie />}
      title={t('No spending to show yet', '暂无支出数据')}
    />
  )
}
export function Ring({ data, label }: { data: { label: string; value: number }[]; label: string }) {
  const { t, money } = useApp()
  const [index, hover] = useState<number | null>(null)
  const total = sum(data)
  const shown =
    data.length > 6
      ? [...data.slice(0, 5), { label: t('Remaining', '其余'), value: sum(data.slice(5)) }]
      : data
  if (!total) return <EmptyChart />
  const current = index !== null ? shown[index] : undefined
  return (
    <div className="ring-body">
      <div className="donut">
        <svg viewBox="0 0 180 180" aria-hidden>
          {shown.map(({ value }, i) => {
            const portion = (100 * value) / total
            const gap = shown.length === 1 ? 0 : Math.min(0.75, portion * 0.25)
            return (
              <circle
                key={i}
                fill="none"
                cx="90"
                cy="90"
                r="76"
                pathLength="100"
                stroke={colors[i]}
                strokeWidth={current && index === i ? 26 : 22}
                transform="rotate(-90 90 90)"
                strokeDasharray={[portion - gap, 100 - portion + gap].join(' ')}
                strokeDashoffset={(-sum(shown.slice(0, i)) * 100) / total - gap / 2}
                onMouseEnter={() => hover(i)}
                onMouseLeave={() => hover(null)}
              />
            )
          })}
        </svg>
        <div>
          <span>{current ? current.label : label}</span>
          <Hint text={money(total)}>
            <strong
              style={{
                fontSize: current ? '12cqw' : 'min(24px,' + Math.min(12, 103 / money(total).length) + 'cqw)',
              }}
            >
              {current ? ((current.value * 100) / total).toFixed(1) + '%' : money(total)}
            </strong>
          </Hint>
        </div>
      </div>
      <div className="ring-legend">
        {shown.map((d, i) => (
          <div key={i} onMouseEnter={() => hover(i)} onMouseLeave={() => hover(null)}>
            <i style={{ background: colors[i] }} />
            <Hint text={d.label}>
              <span>{d.label}</span>
            </Hint>
            <b>{money(d.value)}</b>
          </div>
        ))}
      </div>
    </div>
  )
}
export interface Point {
  key: string
  label: string
  value: number
  detail: string
  segments?: number[]
}
export function Trend({
  data,
  select,
  segments,
}: {
  data: Point[]
  select: (p: Point) => void
  segments?: string[]
}) {
  const { money, settings, t } = useApp()
  const id = useId().replaceAll(':', '')
  const fmt = new Intl.NumberFormat(settings.language, {
    style: 'currency',
    currency: settings.currency,
    notation: 'compact',
    maximumFractionDigits: 1,
    minimumFractionDigits: 0,
  })
  if (!data.some((d) => d.value > 0)) return <EmptyChart />
  return (
    <div className="trend">
      <ChartContainer
        className="spend-chart"
        config={{ value: { label: t('Spending', '支出'), color: colors[0] } }}
        description={data.map((d) => d.detail + ' ' + money(d.value)).join(', ')}
      >
        <ComposedChart
          data={data}
          margin={{ top: 14, left: 0, right: 15, bottom: 0 }}
          onClick={(event) => {
            const p = data[Number(event.activeTooltipIndex)]
            if (p) select(p)
          }}
        >
          <defs>
            <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#7762fd" stopOpacity={0.26} />
              <stop offset="100%" stopColor="#7762fd" stopOpacity={0.018} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="var(--line)" />
          <XAxis
            dataKey="label"
            axisLine={false}
            tickLine={false}
            tickMargin={12}
            height={33}
            tick={{ fill: 'var(--dsub-muted)', fontSize: 11.5 }}
            minTickGap={8}
            interval="preserveStartEnd"
          />
          <YAxis
            axisLine={false}
            tickLine={false}
            tickFormatter={(n) => fmt.format(n)}
            tick={{ fill: 'var(--dsub-muted)', fontSize: 11.5 }}
            width="auto"
            tickMargin={12}
            tickCount={5}
          />
          <ChartTooltip
            cursor={{ stroke: 'var(--dsub-accent)', strokeDasharray: '4 3' }}
            content={({ active, payload }) => {
              const point = payload?.[0]?.payload as Point | undefined
              return active && point ? (
                <div className="chart-tip">
                  {point.detail}
                  <strong>{money(point.value)}</strong>
                  {segments?.map((label, i) => (
                    <div className="tooltip-row" key={i}>
                      <i style={{ background: colors[i] }} />
                      {label}
                      <b>{money(point.segments![i])}</b>
                    </div>
                  ))}
                </div>
              ) : null
            }}
          />
          {segments ? (
            segments.map((label, i) => (
              <Bar
                key={i}
                dataKey={'segments.' + i}
                name={label}
                stackId="cost"
                fill={colors[i]}
                isAnimationActive={false}
                maxBarSize={50}
              />
            ))
          ) : (
            <Area
              type="monotone"
              name={t('Spending', '支出')}
              dataKey="value"
              stroke="#7160ef"
              strokeWidth={3}
              fill={'url(#' + id + ')'}
              isAnimationActive={false}
              dot={data.length > 18 ? false : { r: 3.8, fill: 'var(--panel)', strokeWidth: 2.2 }}
              activeDot={{ r: 5.5, stroke: 'var(--panel)', strokeWidth: 2 }}
            />
          )}
        </ComposedChart>
      </ChartContainer>
    </div>
  )
}
