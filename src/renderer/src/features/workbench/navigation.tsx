import { useEffect, useState } from 'react';
import {
  FileTextOutlined,
  ReadOutlined,
  NodeIndexOutlined,
  BranchesOutlined,
  FieldTimeOutlined,
  BulbOutlined,
  TeamOutlined,
  HighlightOutlined,
  CheckSquareOutlined,
  BarChartOutlined,
  SearchOutlined,
  SafetyOutlined,
  ToolOutlined
} from '@ant-design/icons';
import type { WorkspaceView } from './layout';
import type { Ref as PlotRef } from '@shared/types/plot';
export const groups: [string, [WorkspaceView | 'safety' | 'library', string, React.ReactNode][]][] = [
  [
    '写作',
    [
      ['writing', '正文', <FileTextOutlined />],
      ['profile', '作品资料', <ReadOutlined />]
    ]
  ],
  [
    '剧情',
    [
      ['outline', '大纲', <NodeIndexOutlined />],
      ['plot', '剧情线', <BranchesOutlined />],
      ['timeline', '时间线', <FieldTimeOutlined />],
      ['foreshadowing', '伏笔', <BulbOutlined />]
    ]
  ],
  ['人物', [['characters', '角色', <TeamOutlined />]]],
  [
    '创作',
    [
      ['creation', '灵感', <HighlightOutlined />],
      ['tasks', '任务', <CheckSquareOutlined />],
      ['progress', '写作统计', <BarChartOutlined />]
    ]
  ],
  [
    '工具',
    [
      ['search', '全局搜索', <SearchOutlined />],
      ['safety', '数据安全', <SafetyOutlined />],
      ['library', '功法大全', <ToolOutlined />]
    ]
  ]
];

export function useNavigationHistory(
  workspaceView: WorkspaceView,
  visitId: string | undefined,
  plotFocus?: PlotRef
) {
  type Visit = { view: WorkspaceView; id?: string; ref?: PlotRef };
  const [visits, setVisits] = useState<{ items: Visit[]; index: number }>({ items: [], index: -1 });
  useEffect(() => {
    if (workspaceView === 'writing' && !visitId) return;
    setVisits((old) => {
      const prev = old.items[old.index];
      if (prev?.view === workspaceView && prev.id === visitId) return old;
      const items = [
        ...old.items.slice(0, old.index + 1),
        { view: workspaceView, id: visitId, ref: plotFocus }
      ].slice(-80);
      return { items, index: items.length - 1 };
    });
  }, [workspaceView, visitId]);

  return { visits, setVisits };
}
