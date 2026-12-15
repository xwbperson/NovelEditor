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
    const read = () => void window.novelWorkshop.creation.progress(projectId).then(result => {
      if (!live) return;
      if (!result.ok) throw new Error(result.error.message);
      setProgress(result.data);
      setError('');
    }).catch(e => { if (live) setError(e.message); });
    read();
    const timer = window.setInterval(read, 60000);
    return () => { live = false; window.clearInterval(timer); };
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
    } catch (e) { message.error((e as Error).message); }
    finally { setSaving(false); }
  };

  if (error) return <Alert type="error" message={error} action={<Button onClick={() => refresh(n => n + 1)}>重试</Button>} />;
  if (!progress) return <Spin />;
  const days = progress.days.slice(-range);
  const today = days.at(-1)!;
  const max = Math.max(0, ...days.map(d => d.delta));
  const min = Math.min(0, ...days.map(d => d.delta));
  const scale = max - min || 1;
  const base = -min / scale * 100;

  return <div className="progress-scroll"><div className="writing-progress">
    <header><h3>写作目标</h3>
      <Button icon={<AimOutlined />} onClick={() => setGoals(progress.goals)}>设置目标</Button>
    </header>
    <div className="writing-metrics">
      <Goal title="今日净增" value={today.delta} goal={progress.goals.daily} />
      <Goal title="全书字数" value={progress.words} goal={progress.goals.total} />
      <div><span>连续写作</span><strong>{progress.streak} <small>天</small></strong>
        <small>{today.saves ? '今日已保存 ' + today.saves + ' 次' : '今日尚未保存正文，连续天数计至昨日'}</small>
      </div>
    </div>
    <header><h3>正文净增趋势</h3>
      <Segmented value={range} onChange={setRange}
        options={[{ value: 7, label: '近 7 天' }, { value: 30, label: '近 30 天' }]} />
    </header>
    <p>累计净增 <b>{signed(days.reduce((sum, day) => sum + day.delta, 0))}</b> 字
     　·　有保存记录 <b>{days.filter(day => day.saves).length}</b> 天</p>
    <div className="writing-chart">
      <div className="writing-zero" style={{ bottom: base + '%' }} />
      {days.map((day, i) => {
        const tip = day.date + ' · 净增 ' + signed(day.delta) + ' 字 · 保存 ' + day.saves + ' 次';
        const negative = day.delta < 0;
        return <Tooltip key={day.date} title={tip}>
          <div className="writing-day" aria-label={tip} tabIndex={0}>
            <div className={negative ? 'loss' : day.delta ? 'gain' : 'flat'} style={{
              bottom: (base + Math.min(0, day.delta) / scale * 100) + '%',
              height: Math.abs(day.delta) / scale * 100 + '%'
            }}>
              {range === 7 && <span>{signed(day.delta)}</span>}
            </div>
            {(range === 7 || i % 5 === 0 || i === range - 1) && <small>{i === range - 1 ? '今天' : day.date.slice(5).replace('-', '/')}</small>}
          </div>
        </Tooltip>;
      })}
    </div>
    <small>按本地日期统计正文保存时的字数变化，删改可能产生负值。当天有正文保存记录就计作写作日。灵感、备注与拆章不计入净增。</small>
    {goals && <Modal open title="设置本书写作目标" onCancel={() => setGoals(undefined)} onOk={() => void save()}
      confirmLoading={saving} okText="保存目标" cancelText="取消">
      <div className="writing-goals">
        {([['daily', '每日净增'], ['total', '全书字数']] as const).map(([key, label]) =>
          <label key={key}>{label}
            <InputNumber aria-label={label} addonAfter="字" value={goals[key]} min={0} max={999999999}
              precision={0} onChange={n => setGoals({ ...goals, [key]: n ?? 0 })} />
          </label>)}
        <small>设为 0 即可关闭对应目标。修改目标不会改变历史写作记录。</small>
      </div>
    </Modal>}
  </div></div>;
}

function Goal({ title, value, goal }: { title: string; value: number; goal: number }) {
  const ratio = goal ? Math.min(100, Math.max(0, value / goal * 100)) : 0;
  return <div>
    <span>{title}</span>
    <strong>{number(value)} <small>{goal ? '/ ' + number(goal) : ''} 字</small></strong>
    {goal > 0 ? <><div className="goal-track"><i style={{ width: ratio + '%' }} /></div>
      <small>{ratio >= 100 ? '目标已达成' : '还差 ' + number(goal - value) + ' 字'}</small></> : <small>未设置目标</small>}
  </div>;
}
