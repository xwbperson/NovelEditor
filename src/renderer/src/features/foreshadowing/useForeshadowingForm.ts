import { useSectionSave } from '../writing/useSectionSave';
import { useRestoreDraft } from '../recovery/useFormJournal';
import type { FormInstance } from 'antd';
import type {
  Foreshadowing,
  ForeshadowingOccurrence,
  ForeshadowingType,
  ForeshadowingVisibility,
  ForeshadowingImportance,
  ForeshadowingStatus
} from '@shared/types/domain';

export type ForeshadowingFormValue = {
  title: string;
  summary: string;
  description: string;
  type: ForeshadowingType;
  importance: ForeshadowingImportance;
  status: ForeshadowingStatus;
  visibility: ForeshadowingVisibility;
  surface: string;
  truth: string;
  misdirection: string;
  authorNote: string;
  targetChapterId?: string;
};
export function useForeshadowingForm(
  projectId: string,
  selected: Foreshadowing | undefined,
  form: FormInstance<ForeshadowingFormValue>,
  setItems: React.Dispatch<React.SetStateAction<Foreshadowing[]>>,
  setSaving: React.Dispatch<React.SetStateAction<boolean>>,
  setOccurrences: React.Dispatch<React.SetStateAction<ForeshadowingOccurrence[]>>
) {
  const selectedId = selected?.id;
  const autosave = useSectionSave(selectedId, '伏笔', async (latest) => {
    if (!selected) return;
    const value = await form.validateFields();
    if (!value.title?.trim()) throw new Error('请输入伏笔名称');
    setSaving(true);
    try {
      const result = await window.novelWorkshop.foreshadowing.update({
        projectId,
        foreshadowingId: selected.id,
        ...value,
        targetChapterId: value.targetChapterId ?? null
      });
      if (!result.ok) throw new Error(result.error.message);
      if (!latest()) return;
      setItems((current) => current.map((item) => (item.id === result.data.id ? result.data : item)));
      setOccurrences(result.data.occurrences);
    } finally {
      setSaving(false);
    }
  });

  useRestoreDraft<ForeshadowingFormValue>('伏笔', selectedId, (data) => {
    form.setFieldsValue(data);
    autosave.stage(data);
  });
  return autosave;
}
