import { useSectionSave } from '../writing/useSectionSave';
import { useRestoreDraft } from '../recovery/useFormJournal';
import type { FormInstance } from 'antd';
import type { OutlineNode, OutlineStatus } from '@shared/types/domain';

export type OutlineFormValue = {
  title: string;
  status: OutlineStatus;
  linkedChapterIds?: string[];
  content?: string;
};
export function useOutlineForm(
  projectId: string,
  detailNode: OutlineNode | undefined,
  form: FormInstance<OutlineFormValue>,
  setNodes: React.Dispatch<React.SetStateAction<OutlineNode[]>>
) {
  const detailNodeId = detailNode?.id;
  const autosave = useSectionSave(detailNodeId, '大纲', async (latest) => {
    if (!detailNode) return;

    const value = await form.validateFields();
    if (!value.title?.trim()) throw new Error('请输入节点名称');
    const result = await window.novelWorkshop.outline.update({
      projectId,
      nodeId: detailNode.id,
      title: value.title,
      status: value.status,
      linkedChapterIds: value.linkedChapterIds ?? [],
      content: value.content
    });

    if (!result.ok) throw new Error(result.error.message);
    if (latest()) setNodes((items) => items.map((item) => (item.id === result.data.id ? result.data : item)));
  });

  useRestoreDraft<OutlineFormValue>('大纲', detailNodeId, (data) => {
    form.setFieldsValue(data);
    autosave.stage(data);
  });
  return autosave;
}
