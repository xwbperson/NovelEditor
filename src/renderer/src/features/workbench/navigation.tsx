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
import { recordVisit, type Visit, type HistoryState } from './history';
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

export function useNavigationHistory({ view, id, ref }: Visit) {
  const [visits, setVisits] = useState<HistoryState>({ items: [], index: -1 });
  useEffect(() => {
    setVisits((old) => recordVisit(old, { view, id, ref }));
  }, [view, id, ref]);
  return { visits, setVisits };
}
