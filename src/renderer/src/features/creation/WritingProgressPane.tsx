import { useStudio } from '../writing/studio';
import type { Day } from '@shared/types/studio';
import { useEffect, useState } from 'react';
import { Alert, App, Button, InputNumber, Modal, Segmented, Spin, Tooltip } from 'antd';
import { AimOutlined } from '@ant-design/icons';
import type { Goals, WritingProgress } from '@shared/types/creation';

const number = (value: number) => value.toLocaleString('zh-CN');
const signed = (value: number) => (value > 0 ? '+' : '') + number(value);

export function WritingProgressPane({ projectId }: { projectId: string }) {
  const { message } = App.useApp();
  const [progress, setProgress] = useState<WritingProgress>();
  const [range, setRange] = useState(7);
  const [goals, setGoals] = useState<Goals>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [request, refresh] = useState(0);

  useEffect(() => {
    let live = true;
    const read = () =>
      void window.novelWorkshop.creation
        .progress(projectId)
        .then((result) => {
          if (!live) return;
          if (!result.ok) throw new Error(result.error.message);
          setProgress(result.data);
          setError('');
        })
        .catch((e) => {
          if (live) setError(e.message);
        });
    read();
    const timer = window.setInterval(read, 60000);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [projectId, request]);

  const save = async () => {
    if (!goals || saving) return;
    setSaving(true);
    try {
      const result = await window.novelWorkshop.creation.goals({ projectId, ...goals });
      if (!result.ok) throw new Error(result.error.message);
      setProgress(result.data);
      setGoals(undefined);
      message.success('写作目标已保存');
    } catch (e) {
      message.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (error)
    return (
      <Alert type="error" message={error} action={<Button onClick={() => refresh((n) => n + 1)}>重试</Button>} />
    );
  if (!progress) return <Spin />;
  const days = progress.days.slice(-range);
  const today = days.at(-1)!;
  const max = Math.max(0, ...days.map((d) => d.delta));
  const min = Math.min(0, ...days.map((d) => d.delta));
  const scale = max - min || 1;
  const base = (-min / scale) * 100;

  return (
    <div className="progress-scroll">
      <div className="writing-progress">
        <header>
          <h3>写作目标</h3>
          <Button icon={<AimOutlined />} onClick={() => setGoals(progress.goals)}>
            设置目标
          </Button>
        </header>
        <div className="writing-metrics">
          <Goal title="今日净增" value={today.delta} goal={progress.goals.daily} />
          <Goal title="全书字数" value={progress.words} goal={progress.goals.total} />
          <div>
            <span>连续写作</span>
            <strong>
              {progress.streak} <small>天</small>
            </strong>
            <small>
              {today.saves ? '今日已保存 ' + today.saves + ' 次' : '今日尚未保存正文，连续天数计至昨日'}
            </small>
          </div>
        </div>
        <header>
          <h3>正文净增趋势</h3>
          <Segmented
            value={range}
            onChange={setRange}
            options={[
              { value: 7, label: '近 7 天' },
              { value: 30, label: '近 30 天' }
            ]}
          />
        </header>
        <p>
          累计净增 <b>{signed(days.reduce((sum, day) => sum + day.delta, 0))}</b> 字 　·　有保存记录{' '}
          <b>{days.filter((day) => day.saves).length}</b> 天
        </p>
        <div className="writing-chart">
          <div className="writing-zero" style={{ bottom: base + '%' }} />
          {days.map((day, i) => {
            const tip = day.date + ' · 净增 ' + signed(day.delta) + ' 字 · 保存 ' + day.saves + ' 次';
            const negative = day.delta < 0;
            return (
              <Tooltip key={day.date} title={tip}>
                <div className="writing-day" aria-label={tip} tabIndex={0}>
                  <div
                    className={negative ? 'loss' : day.delta ? 'gain' : 'flat'}
                    style={{
                      bottom: base + (Math.min(0, day.delta) / scale) * 100 + '%',
                      height: (Math.abs(day.delta) / scale) * 100 + '%'
                    }}
                  >
                    {range === 7 && <span>{signed(day.delta)}</span>}
                  </div>
                  {(range === 7 || i % 5 === 0 || i === range - 1) && (
                    <small>{i === range - 1 ? '今天' : day.date.slice(5).replace('-', '/')}</small>
                  )}
                </div>
              </Tooltip>
            );
          })}
        </div>
        <small>
          按本地日期统计正文保存时的字数变化，删改可能产生负值。当天有正文保存记录就计作写作日。灵感、备注与拆章不计入净增。
        </small>
        <LongProgress
          projectId={projectId}
          target={progress.goals.total}
          words={progress.words}
          today={today.date}
        />
        {goals && (
          <Modal
            open
            title="设置本书写作目标"
            onCancel={() => setGoals(undefined)}
            onOk={() => void save()}
            confirmLoading={saving}
            okText="保存目标"
            cancelText="取消"
          >
            <div className="writing-goals">
              {(
                [
                  ['daily', '每日净增'],
                  ['total', '全书字数']
                ] as const
              ).map(([key, label]) => (
                <label key={key}>
                  {label}
                  <InputNumber
                    aria-label={label}
                    addonAfter="字"
                    value={goals[key]}
                    min={0}
                    max={999999999}
                    precision={0}
                    onChange={(n) => setGoals({ ...goals, [key]: n ?? 0 })}
                  />
                </label>
              ))}
              <small>设为 0 即可关闭对应目标。修改目标不会改变历史写作记录。</small>
            </div>
          </Modal>
        )}
      </div>
    </div>
  );
}

function Goal({ title, value, goal }: { title: string; value: number; goal: number }) {
  const ratio = goal ? Math.min(100, Math.max(0, (value / goal) * 100)) : 0;
  return (
    <div>
      <span>{title}</span>
      <strong>
        {number(value)} <small>{goal ? '/ ' + number(goal) : ''} 字</small>
      </strong>
      {goal > 0 ? (
        <>
          <div className="goal-track">
            <i style={{ width: ratio + '%' }} />
          </div>
          <small>{ratio >= 100 ? '目标已达成' : '还差 ' + number(goal - value) + ' 字'}</small>
        </>
      ) : (
        <small>未设置目标</small>
      )}
    </div>
  );
}

function dateKey(d: Date) {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(
    '-'
  );
}
function LongProgress({
  projectId,
  target,
  words,
  today
}: {
  projectId: string;
  target: number;
  words: number;
  today: string;
}) {
  const { volumes } = useStudio();
  const [days, setDays] = useState<Day[]>([]);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('周');
  useEffect(() => {
    let active = true;
    void window.novelWorkshop.studio
      .periods(projectId)
      .then((result) => {
        if (!result.ok) throw new Error(result.error.message);
        if (active) setDays(result.data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [projectId, today]);
  const periods = new Map<string, Day[]>();
  for (const d of days) {
    const date = new Date(d.date + 'T12:00:00');
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    const label = mode === '周' ? dateKey(date) + ' 起' : d.date.slice(0, mode === '月' ? 7 : 4);
    periods.set(label, [...(periods.get(label) ?? []), d]);
  }
  const start = new Date(today + 'T12:00:00');
  start.setDate(start.getDate() - 29);
  const sample = days.filter((d) => d.date >= dateKey(start) && d.date <= today && d.saves);
  const pace = sample.reduce((s, d) => s + d.net, 0) / 30;
  const eta = new Date(today + 'T12:00:00');
  if (pace > 0) eta.setDate(eta.getDate() + Math.ceil((target - words) / pace));
  return (
    <section className="long-progress">
      <header>
        <h3>写作明细</h3>
        <Segmented value={mode} options={['周', '月', '年']} onChange={setMode} />
      </header>
      {error && <Alert type="error" message={error} />}
      <table>
        <thead>
          <tr>
            {['周期', '净增', '新增', '删除', '粘贴字数', '替换处数', '活跃时长', '每小时新增'].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...periods].reverse().map(([label, rows]) => {
            const totals = rows.reduce(
              (a, d) => ({
                added: a.added + (d.activity?.added ?? 0),
                removed: a.removed + (d.activity?.removed ?? 0),
                pasted: a.pasted + (d.activity?.pasted ?? 0),
                replaced: a.replaced + (d.activity?.replaced ?? 0),
                ms: a.ms + (d.activity?.ms ?? 0)
              }),
              { added: 0, removed: 0, pasted: 0, replaced: 0, ms: 0 }
            );
            const has = rows.some((d) => d.activity),
              partial = rows.some((d) => !d.activity);
            return (
              <tr key={label}>
                <td>
                  {label}
                  {partial && has ? ' *' : ''}
                </td>
                <td>{signed(rows.reduce((a, d) => a + d.net, 0))}</td>
                {['added', 'removed', 'pasted', 'replaced'].map((k) => (
                  <td key={k}>{has ? number(totals[k as keyof typeof totals]) : '—'}</td>
                ))}
                <td>
                  {has ? Math.floor(totals.ms / 60000) + '分' + (Math.floor(totals.ms / 1000) % 60) + '秒' : '—'}
                </td>
                <td>{totals.ms >= 60000 ? number(Math.round((totals.added * 3600000) / totals.ms)) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <small>
        按本地日期汇总，周一为周首。活跃时长累计正文同次聚焦、相邻编辑间隔不超过 60 秒的时间，至少 1
        分钟才计算速度。新增包含粘贴和替换写入。旧记录只计净增，* 表示明细仅覆盖部分日期。
      </small>
      <p>
        预计完稿　
        <strong>
          {!target
            ? '未设全书目标'
            : words >= target
              ? '已达到目标'
              : sample.length < 3
                ? '还需积累至少 3 个写作日'
                : pace <= 0 || !Number.isFinite(eta.getTime())
                  ? '近期无正增长，暂不估算'
                  : dateKey(eta)}
        </strong>
      </p>
      <small>按最近 30 个自然日净增均值估算，包含停笔日。当前日均 {pace.toFixed(1)} 字。</small>
      <h3>卷章字数分布</h3>
      {volumes.map((v, i) => {
        const list = v.chapters ?? [],
          total = list.reduce((n, c) => n + c.wordCount, 0);
        return (
          <details key={v.id}>
            <summary>
              第 {i + 1} 卷 {v.title}　{list.length} 章 · {number(total)} 字 ·{' '}
              {words ? Math.round((total / words) * 100) : 0}%
            </summary>
            {list.map((c, j) => (
              <div key={c.id}>
                <span>
                  第 {j + 1} 章 {c.title}
                </span>
                <progress max={total || 1} value={c.wordCount} />
                <small>{number(c.wordCount)} 字</small>
              </div>
            ))}
          </details>
        );
      })}
    </section>
  );
}
